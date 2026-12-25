import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { analyse, sampleChain, type ChainAnalysis, type Contract } from "../../../shared/analytics";
import { parseNseCsv, type Chain } from "../../../shared/chain";
import { LineChart } from "../charts";
import { api, useEngine } from "../engine";
import { Card, count, NumberField, Oops, pct, price, Seg, Stat } from "../ui";

// Kept for the life of the tab, so moving to the pricer and back doesn't lose the chain.
let kept: Chain | null = null;
type Source = "sample" | "file" | "live";

export function pricerLink(c: Contract, a: ChainAnalysis) {
  const q = new URLSearchParams({ type: c.type, spot: a.forward.toFixed(2), strike: String(c.strike), rate: String(a.rate), dividend: String(a.rate), vol: (Number.isFinite(c.iv) ? c.iv : a.atmVol).toFixed(5), days: (a.years * 365).toFixed(3), bid: String(c.quote.bid), ask: String(c.quote.ask) });
  return `/pricer?${q}`;
}

export default function Options() {
  const { engine, scenarios } = useEngine(), go = useNavigate();
  const [chain, setChain] = useState<Chain>(() => kept ?? sampleChain(engine, Date.now()));
  const [source, setSource] = useState<Source>(chain.source === "nse-file" ? "file" : chain.source === "broker" ? "live" : "sample");
  const [rate, setRate] = useState(0.06), [error, setError] = useState(""), [over, setOver] = useState(false), [side, setSide] = useState<"call" | "put">("call");
  useEffect(() => { kept = chain; }, [chain]);
  const market = scenarios[0].market;
  const { a, problem } = useMemo(() => {
    try { return { a: analyse(engine, chain, rate, Math.min(Date.now(), Date.parse(chain.asOf)), market.tradingDays), problem: "" }; }
    catch (e) { return { a: null, problem: (e as Error).message }; }
  }, [engine, chain, rate, market]);

  // Draw the bid and ask curves only where a reader could tell them from the mid.
  const wide = useMemo(() => {
    if (!a) return false;
    const v = a.smile.map((p) => p.midIv), gap = a.smile.map((p) => p.askIv - p.bidIv).filter(Number.isFinite);
    return gap.reduce((x, y) => x + y, 0) / gap.length > 0.04 * (Math.max(...v) - Math.min(...v));
  }, [a]);

  const open = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    if (f.size > 5e6) return setError("That file is too large to be an option chain.");
    try { setChain(parseNseCsv(await f.text(), f.name)); } catch (e) { setError((e as Error).message); }
  };

  return <main className="page"><div><h1>Option chain</h1><p className="lede">Load an NSE chain to find the forward, the volatility each option implies, and whether its spread is wide enough to pay for trading it.</p></div>
    <Card title="Quotes" aside={<Seg label="Source" value={source} options={[["sample", "Sample"], ["file", "NSE file"], ["live", "Live, via Upstox"]]} onChange={(v) => { setSource(v); setError(""); if (v === "sample") setChain(sampleChain(engine, Date.now())); }} />}>
      {source === "sample" && <p className="muted">Synthetic quotes made by our own model, so you can try the page. They are not market prices.</p>}
      {source === "file" && <><p className="muted">On <a href="https://www.nseindia.com/option-chain" target="_blank" rel="noreferrer">NSE's option chain page</a>, choose an underlying and expiry, then use the CSV download link above the table. The file stays in your browser.</p>
        <label className={`drop${over ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); open(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".csv,text/csv" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ""; }} />Drop the CSV here, or choose a file</label></>}
      {source === "live" && <Live onChain={setChain} onError={setError} />}
      {error && <Oops>{error}</Oops>}
      <div className="row" style={{ alignItems: "end" }}>
        <label className="field" style={{ width: 170 }}>Expiry<input type="date" value={chain.expiry} onChange={(e) => setChain({ ...chain, expiry: e.target.value })} /></label>
        <div style={{ width: 170 }}><NumberField label="Interest rate, %" value={rate * 100} min={0} max={30} step={0.25} onChange={(v) => setRate(v / 100)} /></div>
        <span className="dim small">{chain.underlying} · {chain.rows.length} strikes · {new Date(chain.asOf).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span></div></Card>
    {!a ? <Oops>{chain.expiry ? problem : "Enter the chain's expiry date to continue."}</Oops> : <>
      <div className="stats"><Stat label="forward, from put–call parity" value={price(a.forward)} /><Stat label="at-the-money volatility" value={pct(a.atmVol)} /><Stat label="implied move per day" value={`±${pct(a.dailyMove, 2)}`} />
        <Stat label="days to expiry" value={(a.years * 365).toFixed(1)} /><Stat label="strikes with two-way quotes" value={a.pairs} /></div>
      <Card title="Volatility smile" aside="Out-of-the-money options">
        <LineChart label="Implied volatility by strike" fx={(v) => count(v)} fy={(v) => pct(v)} guide={{ x: a.forward, name: "Forward" }} xTitle="Strike" series={[
          { name: "Mid", color: "var(--s1)", x: a.smile.map((p) => p.strike), y: a.smile.map((p) => p.midIv), dots: a.smile.length < 60 }, ...(wide ? [
          { name: "Bid", color: "var(--s3)", thin: true, x: a.smile.map((p) => p.strike), y: a.smile.map((p) => p.bidIv) }, { name: "Ask", color: "var(--s2)", thin: true, x: a.smile.map((p) => p.strike), y: a.smile.map((p) => p.askIv) }] : [])]} />
        {a.fit && <p className="dim small">{!wide && "Bid and ask are too close together to draw apart. "}Fitting parity across strikes gives an implied rate of {pct(a.fit.rate)} ± {pct(1.96 * a.fit.rateSe)}. {1.96 * a.fit.rateSe > 0.01 ? "That is too uncertain to use, so prices use the rate you entered." : "Prices use the rate you entered."}</p>}</Card>
      {a.dailyMove < 0.2 && <Card title="Trade this volatility"><div className="row"><p className="muted" style={{ flex: "1 1 340px" }}>Run the futures simulator at this chain's level, moving as much each day as these options expect.</p>
        <Link className="btn primary" to={`/?scenario=nifty&vol=${a.dailyMove.toFixed(5)}&spot=${a.forward.toFixed(1)}`}>Make a market in it</Link></div></Card>}
      <Card title="Does the spread cover the cost?" aside={<Seg label="Type" value={side} options={[["call", "Calls"], ["put", "Puts"]]} onChange={setSide} />}>
        <p className="muted">A market maker buys at the bid and sells at the ask. Taxes and charges set a minimum spread below which even perfect trading loses money. Choose a row to price it.</p>
        <div className="scroll"><table><thead><tr><th className="n">Strike</th><th className="n">Bid</th><th className="n">Ask</th><th className="n">Implied vol</th><th className="n">Delta</th><th className="n">Spread</th><th className="n">Needed</th><th>Covers cost?</th><th /></tr></thead><tbody>
          {a.contracts.filter((c) => c.type === side).map((c) => <tr key={c.strike} className="click" onClick={() => go(pricerLink(c, a))}><td className="n">{count(c.strike)}</td><td className="n">{price(c.quote.bid)}</td><td className="n">{price(c.quote.ask)}</td><td className="n">{pct(c.iv)}</td>
            <td className="n">{Number.isFinite(c.delta) ? c.delta.toFixed(2).replace("-", "−") : "–"}</td><td className="n">{price(c.spread)}</td><td className="n">{price(c.breakeven)}</td><td className={c.spread > c.breakeven ? "good" : "bad"}>{c.spread > c.breakeven ? "Yes" : "No"}, {(c.spread / c.breakeven).toFixed(1)}×</td><td><Link to={pricerLink(c, a)} onClick={(e) => e.stopPropagation()}>Price</Link></td></tr>)}</tbody></table></div></Card></>}
  </main>;
}

function Live({ onChain, onError }: { onChain: (c: Chain) => void; onError: (e: string) => void }) {
  const [token, setToken] = useState(""), [underlying, setUnderlying] = useState("NIFTY"), [expiry, setExpiry] = useState("current_week"), [busy, setBusy] = useState(false);
  return <form className="stack" onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); onError("");
    try { onChain(await api<Chain>("/chain", { underlying, expiry }, { "x-broker-token": token.trim() })); } catch (x) { onError((x as Error).message); }
    setBusy(false);
  }}><p className="muted">Uses your own Upstox account's data. Paste an access token from <a href="https://account.upstox.com/developer/apps" target="_blank" rel="noreferrer">Upstox developer apps</a>. It is sent through our server to Upstox for this request only, and is never stored. An access token can also place orders, so treat it like a password.</p>
    <div className="row" style={{ alignItems: "end" }}>
      <label className="field" style={{ flex: "1 1 240px" }}>Access token<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} required /></label>
      <label className="field" style={{ width: 150 }}>Underlying<select value={underlying} onChange={(e) => { setUnderlying(e.target.value); setExpiry("current_month"); }}><option>NIFTY</option><option>BANKNIFTY</option></select></label>
      <label className="field" style={{ width: 160 }}>Expiry<select value={expiry} onChange={(e) => setExpiry(e.target.value)}>{underlying === "NIFTY" && <><option value="current_week">This week</option><option value="next_week">Next week</option></>}<option value="current_month">This month</option><option value="next_month">Next month</option></select></label>
      <button className="btn primary" disabled={busy}>{busy ? "Getting quotes…" : "Get quotes"}</button></div></form>;
}
