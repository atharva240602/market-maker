// Turns a chain of quotes into a forward, implied volatilities and a cost check, using the C++ pricer.
import { mid, optionBreakeven, usable, yearsToExpiry, type Chain, type OptionQuote } from "./chain";
import type { Engine, OptionInput, ParityFit } from "./engine/twoway.js";

export interface Contract {
  type: "call" | "put"; strike: number; quote: OptionQuote; mid: number; spread: number;
  iv: number; delta: number;      // NaN when no volatility reproduces the price
  breakeven: number;              // spread needed to pay the charges on a buy and a sell
}
export interface SmilePoint { strike: number; type: "call" | "put"; bidIv: number; midIv: number; askIv: number }
export interface ChainAnalysis {
  forward: number; years: number; rate: number; atmVol: number; dailyMove: number;
  fit: ParityFit | null; smile: SmilePoint[]; contracts: Contract[]; pairs: number;
}

/** Black-76 inputs: with dividend = rate the Black-Scholes spot is the forward. */
const onForward = (type: "call" | "put", forward: number, strike: number, rate: number, vol: number, expiry: number): OptionInput =>
  ({ type, spot: forward, strike, rate, dividend: rate, vol, expiry });

const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function analyse(engine: Engine, chain: Chain, rate: number, now: number, tradingDays: number): ChainAnalysis {
  const years = yearsToExpiry(chain.expiry, now);
  if (!(years > 0)) throw new Error("This chain has already expired. Check the expiry date.");
  const both = chain.rows.filter((r) => usable(r.call) && usable(r.put));
  if (both.length < 3) throw new Error("Too few strikes have both a call and a put quote.");

  // Put-call parity: F = K + (C - P) e^{rT}. Use the strikes where calls and puts are closest in price;
  // far strikes are illiquid and their wide quotes would distort the estimate.
  const near = [...both].sort((a, b) => Math.abs(mid(a.call) - mid(a.put)) - Math.abs(mid(b.call) - mid(b.put)));
  const forward = median(near.slice(0, 7).map((r) => r.strike + (mid(r.call) - mid(r.put)) * Math.exp(rate * years)));

  // The regression also implies a rate. Over a few days it is very uncertain, so it is shown, not used.
  const used = near.slice(0, 25);
  const reg = used.length >= 5 ? engine.parity(used.map((r) => ({
    strike: r.strike, callMid: mid(r.call), putMid: mid(r.put),
    callSpread: r.call.ask - r.call.bid, putSpread: r.put.ask - r.put.bid,
  })), chain.spot ?? forward, years, false) : null;

  const iv = (type: "call" | "put", strike: number, price: number) =>
    engine.impliedVol(onForward(type, forward, strike, rate, 0.2, years), price).vol;

  const contracts: Contract[] = [], smile: SmilePoint[] = [];
  for (const row of chain.rows) {
    for (const type of ["call", "put"] as const) {
      const q = row[type];
      if (!usable(q)) continue;
      const m = mid(q), vol = iv(type, row.strike, m);
      const delta = Number.isFinite(vol) ? engine.blackScholes(onForward(type, forward, row.strike, rate, vol, years)).delta : NaN;
      contracts.push({ type, strike: row.strike, quote: q, mid: m, spread: q.ask - q.bid, iv: vol, delta, breakeven: optionBreakeven(m) });
      // The smile uses out-of-the-money options: they carry the volatility information.
      const outOfMoney = type === "call" ? row.strike >= forward : row.strike < forward;
      if (outOfMoney && Number.isFinite(vol) && Math.abs(delta) > 0.01)
        smile.push({ strike: row.strike, type, midIv: vol, bidIv: iv(type, row.strike, q.bid), askIv: iv(type, row.strike, q.ask) });
    }
  }
  if (smile.length < 2) throw new Error("No implied volatilities could be found. Check the expiry date.");

  // At-the-money volatility: straight line between the strikes on either side of the forward.
  const hi = smile.findIndex((p) => p.strike >= forward);
  let atmVol: number;
  if (hi <= 0) atmVol = smile[hi === 0 ? 0 : smile.length - 1].midIv;
  else {
    const a = smile[hi - 1], b = smile[hi], w = (forward - a.strike) / (b.strike - a.strike);
    atmVol = a.midIv + w * (b.midIv - a.midIv);
  }
  return { forward, years, rate, atmVol, dailyMove: atmVol / Math.sqrt(tradingDays), fit: reg && !reg.error ? reg.fit : null, smile, contracts, pairs: both.length };
}

/** A synthetic NIFTY chain: model prices on a made-up smile, with spreads that widen away from the money. */
export function sampleChain(engine: Engine, now: number): Chain {
  const spot = 25000, rate = 0.06, dividend = 0.012;
  // A Tuesday 15:30 IST expiry, at least two weeks out.
  const d = new Date(now + 14 * 86400_000);
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  const expiry = d.toISOString().slice(0, 10), years = yearsToExpiry(expiry, now);
  const forward = spot * Math.exp((rate - dividend) * years), tick = 0.05;
  const rows = [];
  for (let strike = 23000; strike <= 27000; strike += 100) {
    const x = Math.log(strike / forward) / Math.sqrt(years);
    const vol = 0.125 - 0.11 * x + 0.32 * x * x;
    const make = (type: "call" | "put"): OptionQuote => {
      const p = engine.blackScholes({ type, spot, strike, rate, dividend, vol, expiry: years }).price;
      const noise = Math.abs(Math.sin(strike * (type === "call" ? 0.137 : 0.211)));
      const inMoney = Math.max(0, type === "call" ? forward - strike : strike - forward);
      const half = Math.max(tick, p * 0.0018 * (0.6 + noise) + inMoney * 0.0022);
      const bid = Math.max(0, Math.floor((p - half) / tick) * tick), ask = Math.ceil((p + half) / tick) * tick;
      const oi = Math.round(9e6 * Math.exp(-(((strike - spot) / 900) ** 2)) * (0.6 + noise) / 65) * 65;
      return { bid: +bid.toFixed(2), ask: +ask.toFixed(2), ltp: +(Math.round(p / tick) * tick).toFixed(2), oi, volume: oi * 3 };
    };
    rows.push({ strike, call: make("call"), put: make("put") });
  }
  return { underlying: "NIFTY (synthetic)", spot, expiry, asOf: new Date(now).toISOString(), source: "sample", rows };
}
