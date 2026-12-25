import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BENCHMARK, pack, type Command, type FinishedRound, type RoundResult, type Who } from "../../../shared/types";
import { LineChart, Waterfall } from "../charts";
import { api, ok, useEngine } from "../engine";
import { Card, count, money, Oops, pct, price, Seg, Stat, STRATEGY, tone, WHO } from "../ui";
import type { Round } from "./Trade";

const ORDER: Who[] = ["noise", "informed", "rival", "taken"];

function verdict(r: RoundResult, horizon: number): string {
  const a = r.byHorizon[horizon], t = a.total;
  if (!r.fillCount) return "Nobody traded with you, so you neither made nor lost anything. Quote tighter to get filled.";
  const out = [t.spread >= 0 ? `You earned ${money(t.spread)} from quoting a spread.` : `Stale quotes meant you gave away ${money(-t.spread)} of spread instead of earning it.`];
  out.push(t.adverse < 0 ? `Prices then moved against your trades by ${money(-t.adverse)}.` : `Prices then moved in favour of your trades by ${money(t.adverse)}.`);
  out.push(`Holding a position ${t.inventory >= 0 ? "made" : "cost"} ${money(Math.abs(t.inventory))}, and charges ${a.closing ? "and closing out " : ""}took ${money(a.fees + a.closing)}.`);
  return out.join(" ");
}

/** Advice drawn only from what happened in the round. */
function tips(r: RoundResult, unit: number, maxUnits: number, horizon: number): string[] {
  const a = r.byHorizon[horizon], out: string[] = [];
  if (!r.fillCount) return out;
  const informed = a.by[1], rival = a.by[2];
  if (informed.fills && -informed.adverse > a.total.spread * 0.5) out.push(`Informed traders took ${money(-informed.adverse)} in ${informed.fills} trades. When several trades in a row hit the same side, widen or shift with them.`);
  if (rival.fills > r.fillCount * 0.15) out.push(`${rival.fills} of ${r.fillCount} trades were faster market makers hitting stale quotes. Quoting wider makes that rarer.`);
  if (r.meanAbsInventory > maxUnits * 0.35) out.push(`You held ${count(r.meanAbsInventory * unit)} on average, so your result depended heavily on where the price went. Shift your quotes sooner to get back to flat.`);
  if (a.fees > Math.max(0, a.total.spread) && a.fees > 0) out.push(`Charges of ${money(a.fees)} were more than the spread you earned. Fewer, wider trades would keep more.`);
  if (!out.length) out.push("No single leak stands out. Try quoting slightly tighter or larger to earn more from uninformed traders.");
  return out;
}

export default function Review({ round, commands, saved, onAgain }: { round: Round; commands: Command[]; saved?: FinishedRound; onAgain?: () => void }) {
  const { engine } = useEngine();
  const { scenario, seed, overrides } = round;
  const [h, setH] = useState(5);
  const { me, bench, flow } = useMemo(() => ({
    me: ok(engine.replay(scenario.id, seed, commands, overrides, true)),
    bench: ok(engine.runStrategy(scenario.id, seed, BENCHMARK, null, overrides, true)),
    flow: ok(engine.runStrategy(scenario.id, seed, "flow", null, overrides, true)),
  }), [engine, scenario, seed, commands, overrides]);
  const t = useMemo(() => Array.from(me.mid, (_, i) => i), [me]);
  const a = me.byHorizon[h], edge = me.pnl.net - bench.pnl.net;
  // Steps to a time of day; sessions shorter than a full day are shown as minutes elapsed.
  const clock = (s: number) => {
    const m = (s / scenario.steps) * scenario.minutes;
    if (scenario.minutes < 300) return `${m.toFixed(0)} min`;
    const d = 555 + Math.round(m); return `${Math.floor(d / 60)}:${String(d % 60).padStart(2, "0")}`;
  };
  const hours = scenario.minutes < 300 ? undefined : [10, 11, 12, 13, 14, 15].map((x) => ((x * 60 - 555) / scenario.minutes) * scenario.steps);
  const per = (r: RoundResult, w: number) => r.byHorizon.map((x) => { const q = r.fills.filter((f) => f.who === ORDER[w]).reduce((s, f) => s + Math.abs(f.qty), 0); return q ? x.by[w].adverse / q : NaN; });
  const horizons = me.byHorizon.map((x) => x.horizon);
  const worst = [...me.fills].map((f) => ({ f, after: f.qty * (me.mid[Math.min(f.step + a.horizon, me.mid.length - 1)] - f.price) - f.fee })).sort((x, y) => x.after - y.after).slice(0, 6);
  const feeRows: [string, number][] = [[scenario.market.taxName, me.fees.tax], ["Exchange charges", me.fees.exchange], ["Stamp duty", me.fees.stamp], ["GST", me.fees.gst], ["SEBI fee", me.fees.regulator]];

  return <main className="page">
    <div className="card-head"><div><h1>{saved ? saved.nickname : "You"} {me.pnl.net < 0 ? "lost" : "made"} {money(Math.abs(me.pnl.net))}</h1>
      <p className="lede">{scenario.name}. The {STRATEGY[BENCHMARK].name.toLowerCase()} bot {bench.pnl.net < 0 ? "lost" : "made"} {money(Math.abs(bench.pnl.net))} on the same day, facing the same prices and traders.</p></div>
      {onAgain ? <button className="btn primary big" onClick={onAgain}>Play again</button> : <Link className="btn primary big" to="/">Play a round</Link>}</div>
    {saved && (saved.checksum === me.checksum ? <p className="note">Verified: replaying the recorded quotes in your browser gives exactly the result stored on the server.</p> : <Oops>This replay doesn't match the stored result, probably because the engine has changed since it was played.</Oops>)}
    <div className="stats">
      <Stat label="net P&L" value={money(me.pnl.net)} tone={tone(me.pnl.net)} /><Stat label="against the bot" value={money(edge, true)} tone={tone(edge)} />
      <Stat label="trades" value={me.fillCount} /><Stat label="average holding" value={count(me.meanAbsInventory * scenario.unit)} /><Stat label="worst drawdown" value={money(-me.maxDrawdown)} />
    </div>
    {!saved && round.id && <Submit id={round.id} commands={commands} />}
    <div className="two">
      <Card title="Where the money came from" aside={<Seg label="Markout horizon" value={h} onChange={setH} options={[[1, "Short"], [5, "Medium"], [8, "Long"]]} />}>
        <Waterfall fmt={(v) => money(v)} total={{ name: "Net P&L", value: a.net }} parts={[
          { name: "Spread capture", value: a.total.spread, hint: "Your price against the public mid when you traded" },
          { name: "Adverse selection", value: a.total.adverse, hint: "How the mid moved just after your trades" },
          { name: "Inventory", value: a.total.inventory, hint: "How the mid moved after that, while you still held the position" },
          { name: "Closing out", value: -a.closing, hint: "Crossing the spread to end the day flat" }, { name: "Charges", value: -a.fees, hint: "Taxes and exchange fees" }]} />
        <p className="dim small">The horizon decides how long after a trade a price move counts as adverse selection ({a.horizon} steps, {(a.horizon / 25).toFixed(1)} seconds of play). The total never changes.</p></Card>
      <Card title="What happened"><p className="verdict">{verdict(me, h)}</p><ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>{tips(me, scenario.unit, scenario.maxUnits, h).map((x) => <li key={x}>{x}</li>)}</ul></Card>
    </div>
    <Card title="What the informed traders knew" aside="The true value was hidden while you played">
      <LineChart label="Public mid, true value and your trades" height={320} xTicks={hours} fx={clock} fy={(v) => price(v, scenario.spot > 5000 ? 0 : 2)} series={[
        { name: "Public mid", color: "var(--ink)", x: t, y: me.mid }, { name: "True value", color: "var(--s3)", x: t, y: me.value, thin: true }]}
        marks={me.fills.map((f) => ({ x: f.step, y: f.price, up: f.qty > 0, color: WHO[f.who!].color, title: `${f.qty > 0 ? "Bought" : "Sold"} ${count(Math.abs(f.qty))} at ${price(f.price)}. Other side: ${WHO[f.who!].name.toLowerCase()}` }))}
        legend={ORDER.filter((w) => me.fills.some((f) => f.who === w)).map((w) => <span key={w}><span style={{ color: WHO[w].color }}>▲ </span>{WHO[w].name}</span>)} /></Card>
    <div className="two">
      <Card title="Price move after your trades" aside="₹ per share; below zero is against you">
        {me.fills.some((f) => f.who === "noise" || f.who === "informed") ? <LineChart zero label="Average price move after trades with uninformed and informed traders" fx={(v) => `${(v / 25).toFixed(0)}s`} fy={(v) => price(v, scenario.spot > 5000 ? 1 : 2).replace("-", "−")} xTitle="Seconds of play after the trade" guide={{ x: a.horizon, name: "Horizon" }}
          series={[0, 1].map((w) => ({ name: WHO[ORDER[w]].name, color: WHO[ORDER[w]].color, x: horizons, y: per(me, w) })).filter((s) => s.y.some(Number.isFinite))} /> : <p className="dim">No trades to measure.</p>}</Card>
      <Card title="P&L through the day" aside="After charges">
        <LineChart zero label="Your P&L against two bots" xTicks={hours} fx={clock} fy={(v) => money(v)} series={[{ name: saved ? saved.nickname : "You", color: "var(--s1)", x: t, y: me.equity },
          { name: STRATEGY[BENCHMARK].name, color: "var(--s2)", x: t, y: bench.equity }, { name: STRATEGY.flow.name, color: "var(--s3)", x: t, y: flow.equity }]} /></Card>
    </div>
    <div className="two">
      <Card title="Most expensive trades"><div className="scroll"><table><thead><tr><th>Time</th><th>Trade</th><th>Other side</th><th className="n">Result</th></tr></thead><tbody>
        {worst.map(({ f, after }) => <tr key={f.step + ":" + f.price}><td className="mono">{clock(f.step)}</td><td>{f.qty > 0 ? "Bought" : "Sold"} {count(Math.abs(f.qty))} at {price(f.price)}</td><td>{WHO[f.who!].name}</td><td className="n">{money(after)}</td></tr>)}</tbody></table></div></Card>
      <Card title="Charges" aside={`${money(me.tradedValue)} traded`}><table><tbody>{feeRows.map(([n, v]) => <tr key={n}><td>{n}</td><td className="n">{money(v)}</td></tr>)}
        <tr><td><b>Total</b></td><td className="n"><b>{money(me.pnl.fees)}</b></td></tr></tbody></table>
        {me.pnl.fees > 0 && <p className="dim small">{scenario.market.taxName} is {pct(me.fees.tax / me.pnl.fees, 0)} of the total.</p>}</Card>
    </div>
  </main>;
}

function Submit({ id, commands }: { id: string; commands: Command[] }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem("nickname") ?? ""; } catch { return ""; } });
  const [done, setDone] = useState<FinishedRound | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  if (done) {
    const link = `${location.origin}/r/${done.id}`;
    return <Card title={`Verified. You are ${done.rank! > 1000 ? "outside the top 1,000" : `number ${done.rank}`} on the board`}><div className="row"><Link className="btn" to="/board">See the leaderboard</Link>
      <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setError(`Copy this link: ${link}`))}>{copied ? "Link copied" : "Copy replay link"}</button></div>{error && <p className="small">{error}</p>}</Card>;
  }
  return <Card title="Put it on the leaderboard" aside="The server replays your quotes to check the score">
    <form className="row" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { setDone(await api<FinishedRound>(`/rounds/${id}/finish`, { nickname: name, commands: commands.map(pack) })); try { localStorage.setItem("nickname", name); } catch { /* private mode */ } }
      catch (x) { setError((x as Error).message); }
      setBusy(false);
    }}><input aria-label="Nickname" placeholder="Nickname" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} style={{ width: 200 }} required />
      <button className="btn primary" disabled={busy}>{busy ? "Checking…" : "Submit score"}</button><span className="dim small">Your nickname and replay will be public.</span></form>
    {error && <Oops>{error}</Oops>}</Card>;
}
