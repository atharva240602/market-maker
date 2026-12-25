import { useCallback, useEffect, useRef, useState } from "react";
import type { BatchResult, Overrides, Strategy } from "../../../shared/types";
import { Intervals } from "../charts";
import { useEngine } from "../engine";
import type { Job } from "../lab.worker";
import { Card, count, money, Oops, pct, Seg, STRATEGIES, STRATEGY, tone } from "../ui";

// Far from the seeds 1 to 120 used to tune the bots.
const FIRST_SEED = 5_000_000, CHUNK = 50;

/** A few background engines sharing one queue of jobs. */
function usePool() {
  const pool = useRef<Worker[]>([]);
  useEffect(() => () => { pool.current.forEach((w) => w.terminate()); pool.current = []; }, []);
  return useCallback((jobs: Omit<Job, "key">[], onEach: (index: number, r: BatchResult) => void) => {
    pool.current.forEach((w) => w.terminate());
    const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    pool.current = Array.from({ length: n }, () => new Worker(new URL("../lab.worker.ts", import.meta.url), { type: "module" }));
    let next = 0, left = jobs.length;
    return new Promise<void>((resolve, reject) => {
      for (const w of pool.current) {
        const feed = () => { if (next < jobs.length) { w.postMessage({ ...jobs[next], key: next }); next++; } else w.terminate(); };
        w.onmessage = (e) => { if (e.data.result.error) { reject(new Error(e.data.result.error)); return; } onEach(e.data.key, e.data.result); if (--left === 0) resolve(); feed(); };
        w.onerror = () => reject(new Error("A background engine failed to start."));
        feed();
      }
    });
  }, []);
}

type Row = Record<"net" | "spread" | "adverse" | "inventory" | "costs" | "fills" | "win" | "se" | "sd", number>;
/** Pools equal-sized chunks: means average; variance is recomputed from every session's result. */
function combine(rs: BatchResult[]): Row {
  const avg = (f: (r: BatchResult) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
  const nets = rs.flatMap((r) => Array.from(r.nets)), net = nets.reduce((a, b) => a + b, 0) / nets.length;
  const sd = Math.sqrt(nets.reduce((a, b) => a + (b - net) ** 2, 0) / (nets.length - 1));
  return { net, sd, se: sd / Math.sqrt(nets.length), spread: avg((r) => r.spread.mean), adverse: avg((r) => r.adverse.mean), inventory: avg((r) => r.inventory.mean), costs: -avg((r) => r.fees.mean + r.closing.mean), fills: avg((r) => r.fills.mean), win: avg((r) => r.winRate) };
}

export default function Lab() {
  const { scenarios, byId } = useEngine();
  const [id, setId] = useState("midcap"), [informed, setInformed] = useState(30), [vol, setVol] = useState(100), [sessions, setSessions] = useState(400), [noFees, setNoFees] = useState(false);
  const s = byId(id)!;
  const change = (x: string) => { setId(x); setInformed(Math.round(byId(x)!.informed * 100)); setVol(100); };
  const overrides: Overrides = { informed: informed / 100, dailyVol: s.dailyVol * (vol / 100), noFees: noFees ? 1 : 0 };
  const config = JSON.stringify([id, informed, vol, sessions, noFees]);

  return <main className="page"><div><h1>Strategy lab</h1><p className="lede">One round is mostly luck. Run the bots through hundreds of simulated days, all facing the same prices and traders, and see which differences are real.</p></div>
    <div className="side">
      <Card title="Market"><label className="field">Scenario<select value={id} onChange={(e) => change(e.target.value)}>{scenarios.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="field">Informed traders: {informed}%<input type="range" min={0} max={90} step={5} value={informed} onChange={(e) => setInformed(+e.target.value)} /></label>
        <label className="field">Volatility: {pct(s.dailyVol * vol / 100)} a day<input type="range" min={25} max={300} step={25} value={vol} onChange={(e) => setVol(+e.target.value)} /></label>
        <label className="field">Days per bot<select value={sessions} onChange={(e) => setSessions(+e.target.value)}>{[200, 400, 1000, 2000].map((n) => <option key={n} value={n}>{count(n)}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={noFees} onChange={(e) => setNoFees(e.target.checked)} />Remove taxes and charges</label></Card>
      <div className="stack" style={{ gap: 20 }}><Compare key={"c" + config} id={id} overrides={overrides} sessions={sessions} /><Heat key={"h" + config} id={id} overrides={overrides} rival={s.rivalHalfTicks} /></div>
    </div></main>;
}

function Compare({ id, overrides, sessions }: { id: string; overrides: Overrides; sessions: number }) {
  const run = usePool();
  const [rows, setRows] = useState<Record<Strategy, Row> | null>(null), [progress, setProgress] = useState<number | null>(null), [error, setError] = useState("");
  const go = async () => {
    const parts = sessions / CHUNK, got: BatchResult[] = [];
    let n = 0; setProgress(0); setError("");
    const jobs = STRATEGIES.flatMap((strategy) => Array.from({ length: parts }, (_, i) => ({ scenario: id, strategy, params: null, overrides, seed: FIRST_SEED + i * CHUNK, sessions: CHUNK })));
    try {
      await run(jobs, (i, r) => { got[i] = r; setProgress(++n / jobs.length); });
      setRows(Object.fromEntries(STRATEGIES.map((x, k) => [x, combine(got.slice(k * parts, (k + 1) * parts))])) as Record<Strategy, Row>);
    } catch (e) { setError((e as Error).message); }
    setProgress(null);
  };
  return <Card title="Compare the bots" aside={rows && `Average of ${count(sessions)} days, with 95% intervals`}>
    <div className="row"><button className="btn primary" onClick={go} disabled={progress !== null}>{progress !== null ? `Running, ${Math.round(progress * 100)}%` : rows ? "Run again" : `Run ${count(sessions * 4)} days`}</button></div>
    {error && <Oops>{error}</Oops>}
    {rows ? <><Intervals fmt={(v) => money(v)} rows={STRATEGIES.map((x) => ({ name: STRATEGY[x].name, color: STRATEGY[x].color, mean: rows[x].net, se: rows[x].se }))} />
      <div className="scroll"><table><thead><tr><th>Bot</th><th className="n">Net P&L</th><th className="n">Spread</th><th className="n">Adverse</th><th className="n">Inventory</th><th className="n">Costs</th><th className="n">Trades</th><th className="n">Std dev</th><th className="n">Winning days</th></tr></thead><tbody>
        {STRATEGIES.map((x) => { const r = rows[x]; return <tr key={x}><td>{STRATEGY[x].name}</td><td className={`n ${tone(r.net)}`}>{money(r.net)}</td><td className="n">{money(r.spread)}</td><td className="n">{money(r.adverse)}</td><td className="n">{money(r.inventory)}</td><td className="n">{money(r.costs)}</td><td className="n">{r.fills.toFixed(0)}</td><td className="n">{money(r.sd)}</td><td className="n">{pct(r.win, 0)}</td></tr>; })}</tbody></table></div></>
      : <ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>{STRATEGIES.map((x) => <li key={x}><b>{STRATEGY[x].name}.</b> {STRATEGY[x].what}</li>)}</ul>}</Card>;
}

const SHARES = [0, 0.15, 0.3, 0.45, 0.6, 0.75], WIDTHS = [0.5, 0.7, 0.85, 1, 1.15, 1.4, 1.8];

function Heat({ id, overrides, rival }: { id: string; overrides: Overrides; rival: number }) {
  const run = usePool();
  const [cells, setCells] = useState<(BatchResult | undefined)[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [strategy, setStrategy] = useState<"skew" | "flow">("skew");
  const go = async (which: "skew" | "flow") => {
    setStrategy(which); setBusy(true); setError(""); const got: BatchResult[] = []; setCells([]);
    try { await run(SHARES.flatMap((informed) => WIDTHS.map((w) => ({ scenario: id, strategy: which, params: { width: w * rival }, overrides: { ...overrides, informed }, seed: FIRST_SEED, sessions: 60 }))), (i, r) => { got[i] = r; setCells([...got]); }); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const max = Math.max(1, ...cells.map((c) => Math.abs(c?.net.mean ?? 0)));
  const paint = (v: number) => `color-mix(in srgb, ${v >= 0 ? "var(--s1)" : "var(--s2)"} ${Math.round(12 + 58 * Math.min(1, Math.abs(v) / max))}%, var(--bg))`;
  return <Card title="How wide should you quote?" aside="Average net P&L over 60 days per cell">
    <p className="muted">Each cell is a half-spread against a share of informed traders. More informed flow pushes the profitable region to wider quotes, until nothing works.</p>
    <div className="row"><Seg label="Bot" value={strategy} options={[["skew", "Inventory skew"], ["flow", "Flow-aware"]]} onChange={(v) => { if (cells.length) go(v); else setStrategy(v); }} />
      <button className="btn primary" disabled={busy} onClick={() => go(strategy)}>{busy ? "Mapping…" : "Draw the map"}</button></div>
    {error && <Oops>{error}</Oops>}
    {cells.length > 0 && <div style={{ overflowX: "auto" }}><div className="heat" style={{ gridTemplateColumns: `86px repeat(${WIDTHS.length}, minmax(62px, 1fr))` }}>
      <div className="dim">informed</div>{WIDTHS.map((w) => <div key={w} className="dim">{(w * rival).toFixed(1)} tk</div>)}
      {SHARES.flatMap((q, i) => [<div key={"q" + q} className="dim">{pct(q, 0)}</div>, ...WIDTHS.map((w, j) => { const c = cells[i * WIDTHS.length + j]; return <div key={q + "," + w} style={{ background: c ? paint(c.net.mean) : "var(--card2)" }} title={c && `${pct(q, 0)} informed, ${(w * rival).toFixed(1)} ticks: ${money(c.net.mean)} ± ${money(1.96 * c.net.se)}, ${c.fills.mean.toFixed(0)} trades`}>{c ? money(c.net.mean) : ""}</div>; })])}</div></div>}</Card>;
}
