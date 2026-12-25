// Option chains: one shape, whichever source they come from.

export interface OptionQuote { bid: number; ask: number; ltp: number; oi: number; volume: number }
export interface ChainRow { strike: number; call: OptionQuote; put: OptionQuote }
export interface Chain {
  underlying: string;
  spot: number | null;   // NSE's file does not always carry it
  expiry: string;        // YYYY-MM-DD
  asOf: string;          // ISO time
  source: "sample" | "nse-file" | "broker";
  rows: ChainRow[];
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < line.length; ++i) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; ++i; } else quoted = !quoted;
    } else if (ch === "," && !quoted) { out.push(cell.trim()); cell = ""; }
    else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

/** "1,234.50" -> 1234.5; NSE writes "-" for no quote. */
const num = (s: string | undefined) => {
  const v = Number((s ?? "").replace(/[,\s₹]/g, ""));
  return s && s !== "-" && Number.isFinite(v) ? v : 0;
};

export function dateFromName(name: string): string | null {
  const m = name.toUpperCase().match(/(\d{1,2})-([A-Z]{3})-(\d{4})/);
  const month = m ? MONTHS.indexOf(m[2]) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

/**
 * Reads the CSV from the "Download (.csv)" link on NSE's option chain page.
 * Columns are found by name, calls to the left of STRIKE and puts to the right, so a change
 * in column order or an added column does not silently misread prices.
 */
export function parseNseCsv(text: string, fileName = ""): Chain {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(splitCsv);
  const norm = (s: string) => s.toUpperCase().replace(/\s+/g, " ").trim();
  const h = lines.findIndex((l) => l.some((c) => /^STRIKE( PRICE)?$/.test(norm(c))));
  if (h < 0) throw new Error("This doesn't look like an NSE option chain: no STRIKE column was found.");
  const head = lines[h].map(norm);
  const strikeCol = head.findIndex((c) => /^STRIKE( PRICE)?$/.test(c));
  const find = (names: string[], from: number, to: number) => {
    for (let i = from; i < to; ++i) if (names.includes(head[i])) return i;
    return -1;
  };
  const side = (from: number, to: number) => ({
    bid: find(["BID", "BID PRICE"], from, to), ask: find(["ASK", "ASK PRICE"], from, to),
    ltp: find(["LTP"], from, to), oi: find(["OI"], from, to), volume: find(["VOLUME"], from, to),
  });
  const c = side(0, strikeCol), p = side(strikeCol + 1, head.length);
  if ([c.bid, c.ask, p.bid, p.ask].includes(-1)) throw new Error("The file has no bid and ask columns for both calls and puts.");
  const quote = (l: string[], s: typeof c): OptionQuote =>
    ({ bid: num(l[s.bid]), ask: num(l[s.ask]), ltp: num(l[s.ltp]), oi: num(l[s.oi]), volume: num(l[s.volume]) });
  const rows = lines.slice(h + 1).filter((l) => num(l[strikeCol]) > 0)
    .map((l) => ({ strike: num(l[strikeCol]), call: quote(l, c), put: quote(l, p) }))
    .sort((a, b) => a.strike - b.strike);
  if (!rows.length) throw new Error("The file has no strikes.");

  const above = lines.slice(0, h).flat().join(" ");
  const spot = above.match(/UNDERLYING[^0-9]*([\d,]+\.?\d*)/i);
  const symbol = fileName.toUpperCase().match(/ED-([A-Z0-9&-]+?)-\d{1,2}-[A-Z]{3}-\d{4}/);
  return {
    underlying: symbol?.[1] ?? "NSE options", spot: spot ? num(spot[1]) : null,
    expiry: dateFromName(fileName) ?? "", asOf: new Date().toISOString(), source: "nse-file", rows,
  };
}

/** Upstox GET /v2/option/chain response. */
export function fromUpstox(body: unknown, underlying: string): Chain {
  const data = (body as { data?: any[] })?.data;
  if (!Array.isArray(data) || !data.length) throw new Error("The broker returned no strikes for that expiry.");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const quote = (o: any): OptionQuote => {
    const m = o?.market_data ?? {};
    return { bid: n(m.bid_price), ask: n(m.ask_price), ltp: n(m.ltp), oi: n(m.oi), volume: n(m.volume) };
  };
  return {
    underlying, spot: n(data[0].underlying_spot_price) || null, expiry: String(data[0].expiry ?? ""),
    asOf: new Date().toISOString(), source: "broker",
    rows: data.map((d) => ({ strike: n(d.strike_price), call: quote(d.call_options), put: quote(d.put_options) }))
      .filter((r) => r.strike > 0).sort((a, b) => a.strike - b.strike),
  };
}

/** Years to 15:30 IST on the expiry date, on a calendar-day basis. */
export function yearsToExpiry(expiry: string, now: number): number {
  const close = Date.parse(`${expiry}T15:30:00+05:30`);
  return Number.isFinite(close) ? Math.max(0, (close - now) / (365 * 86400_000)) : 0;
}

/** A quote both sides of which exist and make sense. */
export const usable = (q: OptionQuote) => q.bid > 0 && q.ask > q.bid;
export const mid = (q: OptionQuote) => (q.bid + q.ask) / 2;

// Option charges since 1 April 2026, on premium. Same regulator, stamp and GST treatment as elsewhere.
export const OPTION_FEES = { taxSell: 0.0015, exchange: 0.0003553, regulator: 0.000001, stampBuy: 0.00003, gst: 0.18 };

/** Spread at which buying and selling one option at `premium` just pays its charges. */
export function optionBreakeven(premium: number): number {
  const f = OPTION_FEES;
  return premium * (f.taxSell + f.stampBuy + 2 * (f.exchange + f.regulator) * (1 + f.gst));
}
