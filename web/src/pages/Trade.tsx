import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Game } from "../../../shared/engine/twoway.js";
import { BENCHMARK, MAX_COMMANDS, STEPS_PER_SECOND, type Command, type Fill, type GameState, type Overrides, type Scenario, type StartedRound } from "../../../shared/types";
import { api, useEngine } from "../engine";
import { Card, count, money, Oops, pct, price, Stat, STRATEGY, tone } from "../ui";
import Review from "./Review";

export interface Round { scenario: Scenario; seed: number; overrides: Overrides | null; id: string | null }

export default function Trade() {
  const { scenarios, byId } = useEngine();
  const [query] = useSearchParams();
  // The Options page links here with a volatility and level taken from a real chain.
  const vol = Number(query.get("vol")), spot = Number(query.get("spot"));
  const fromChain = vol > 0 && vol < 0.2 && spot > 0;
  const [pick, setPick] = useState(byId(query.get("scenario") ?? "")?.id ?? "midcap");
  const [ranked, setRanked] = useState(true);
  const [round, setRound] = useState<Round | null>(null);
  const [commands, setCommands] = useState<Command[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const scenario = byId(pick)!;
  const custom = fromChain && pick === "nifty";

  const start = async () => {
    setBusy(true); setError(""); setCommands(null);
    let seed = crypto.getRandomValues(new Uint32Array(1))[0], id: string | null = null;
    if (ranked && scenario.ranked && !custom) {
      try { ({ id, seed } = await api<StartedRound>("/rounds", { scenario: pick })); }
      catch (e) { setError(`${(e as Error).message} You can still play this round, but it won't count for the leaderboard.`); }
    }
    setRound({ scenario, seed, id, overrides: custom ? { dailyVol: vol, spot } : null });
    setBusy(false);
  };

  if (round && !commands) return <Play key={round.seed} round={round} notice={error} onDone={setCommands} onQuit={() => setRound(null)} />;
  if (round && commands) return <Review round={round} commands={commands} onAgain={() => { setRound(null); setCommands(null); }} />;

  return <main className="page">
    <div><h1>Make a two-way market</h1>
      <p className="lede">Quote a price to buy and a price to sell for one simulated trading day. Some traders are guessing. Some already know where the price is going. Earn the spread without being picked off.</p></div>
    <div className="scenarios">{scenarios.map((s) => <button key={s.id} className="scenario" aria-pressed={s.id === pick} onClick={() => setPick(s.id)}>
      <h3>{s.name}</h3><span className="muted small">{s.blurb}</span>
      <span className="dim small">{pct(s.informed, 0)} informed · tick ₹{s.tick.toFixed(2)}</span></button>)}</div>
    {custom && <p className="note">This round uses the option chain you loaded: a level of {price(spot, 0)} and daily volatility of {pct(vol, 2)}. It isn't ranked.</p>}
    <div className="row">
      <button className="btn primary big" onClick={start} disabled={busy}>{busy ? "Starting…" : "Start the day"}</button>
      {scenario.ranked && !custom && <label className="check"><input type="checkbox" checked={ranked} onChange={(e) => setRanked(e.target.checked)} />Ranked: score against the {STRATEGY[BENCHMARK].name.toLowerCase()} bot</label>}
    </div>
    <div className="two">
      <Card title="How to play"><div className="stack muted">
        <p>Your quotes follow the public price automatically. You decide four things: how <b>wide</b> to quote, how far to <b>shift</b> both prices, what <b>size</b> to show, and when to get out.</p>
        <p>Holding too much? Shift down if you own shares, up if you are short, so the next trade brings you back. If one side keeps getting hit, someone may know something: widen, or shift with them.</p>
        <p>A day takes three minutes. Whatever you still hold at the close is sold at a cost.</p></div></Card>
      <Card title="What this market costs"><p className="muted">Buying and selling one {scenario.unit === 65 ? "unit of the index" : "share"} costs {scenario.breakeven > 0 ? <><b>₹{price(scenario.breakeven)}</b> in taxes and charges, or {Math.round(scenario.breakeven / scenario.tick)} ticks. The tightest competitor quotes a spread of about {Math.round(2 * scenario.rivalHalfTicks)} ticks.</> : <>nothing here.</>}</p>
        <p className="muted">{scenario.id === "nifty" ? "Charges alone are several times the spread. No bot we built survives this, which is the point of the scenario." : scenario.breakeven > 0 ? "So there is room to earn, if you avoid the informed traders." : "Your profit is the spread minus what informed traders take."}</p>
        <Link to="/how" className="small">How the simulation works</Link></Card>
    </div>
  </main>;
}

const VIEW = 700; // steps on screen

function Play({ round, notice, onDone, onQuit }: { round: Round; notice: string; onDone: (c: Command[]) => void; onQuit: () => void }) {
  const { engine } = useEngine();
  const { scenario } = round;
  const start = Math.round(scenario.rivalHalfTicks);
  const [quote, setQuote] = useState({ width: start, skew: 0, units: 1 });
  const [state, setState] = useState<GameState | null>(null);
  const [paused, setPaused] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const log = useRef<Command[]>([]);
  const size = useRef(1);
  const pausedRef = useRef(paused); pausedRef.current = paused;
  const quoteRef = useRef(quote); quoteRef.current = quote;
  const doneRef = useRef(onDone); doneRef.current = onDone;

  const send = useCallback((change: Partial<typeof quote>, flatten = false) => {
    const g = game.current;
    if (!g || g.done() || log.current.length >= MAX_COMMANDS) return;
    const q = { ...quoteRef.current, ...change };
    q.width = Math.min(400, Math.max(1, q.width)); q.skew = Math.min(400, Math.max(-400, q.skew)); q.units = Math.min(5, Math.max(0, q.units));
    if (q.units > 0) size.current = q.units;
    log.current.push({ step: g.step() + 1, ...q, flatten });
    g.command(q.width, q.skew, q.units, flatten);
    quoteRef.current = q;
    setQuote(q);
  }, []);
  const nudge = Math.max(1, Math.round(start / 8));

  useEffect(() => {
    const g = new engine.Game(scenario.id, round.seed, round.overrides);
    game.current = g; log.current = [];
    send({});
    const mids: number[] = [], bids: (number | undefined)[] = [], asks: (number | undefined)[] = [], fills: Fill[] = [];
    let raf = 0, last = performance.now(), owed = 0;
    const frame = (t: number) => {
      // A hidden tab stops the clock rather than letting the market run unattended.
      if (!pausedRef.current) owed += Math.min(0.1, (t - last) / 1000) * STEPS_PER_SECOND;
      last = t;
      let s: GameState | null = null;
      while (owed >= 1 && !g.done()) {
        g.advance(1); owed -= 1;
        s = g.state(); bids[s.step] = s.bid; asks[s.step] = s.ask;
      }
      if (s) {
        mids.push(...g.mids(mids.length)); fills.push(...g.fills(fills.length));
        setState(s);
        if (canvas.current) draw(canvas.current, scenario, mids, bids, asks, fills);
      }
      if (g.done()) { doneRef.current(log.current); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); game.current = null; g.delete(); };
  }, [engine, round, scenario, send]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const q = quoteRef.current;
      const act: Record<string, () => void> = {
        ArrowUp: () => send({ skew: q.skew + nudge }), ArrowDown: () => send({ skew: q.skew - nudge }),
        ArrowRight: () => send({ width: q.width + nudge }), ArrowLeft: () => send({ width: q.width - nudge }),
        f: () => send({}, true), F: () => send({}, true), " ": () => send({ units: q.units ? 0 : size.current }),
        ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), () => send({ units: n })])),
      };
      if (act[e.key]) { e.preventDefault(); if (!pausedRef.current) act[e.key](); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [send, nudge]);

  const step = state?.step ?? 0, left = Math.ceil((scenario.steps - 1 - step) / STEPS_PER_SECOND);
  const cap = scenario.maxUnits * scenario.unit, pos = state?.position ?? 0;
  const digits = 2;
  return <main className="page">
    <div className="card-head"><h1>{scenario.name}</h1><div className="row">
      {!round.id && <button className="btn" onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button>}
      <button className="btn" onClick={onQuit}>Leave</button></div></div>
    {notice && <Oops>{notice}</Oops>}
    <div className="stats">
      <Stat label={round.id ? "left, ranked" : "left"} value={`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`} />
      <Stat label="P&L after charges" value={money(state?.equity ?? 0)} tone={tone(state?.equity ?? 0)} />
      <Stat label={`holding, limit ${count(cap)}`} value={pos === 0 ? "Flat" : `${pos > 0 ? "Long" : "Short"} ${count(Math.abs(pos))}`} tone={Math.abs(pos) > cap * 0.6 ? "bad" : ""} />
      <Stat label="charges paid" value={money(state?.fees ?? 0)} />
      <Stat label="trades" value={state?.fills ?? 0} />
    </div>
    <div className="game">
      <Card title="Price and your quotes" aside={<span className="legend"><span><i style={{ background: "var(--ink)" }} />Public mid</span><span><i style={{ background: "var(--s1)" }} />Your bid and ask</span><span>▲ you bought ▼ you sold</span></span>}>
        <canvas className="live" ref={canvas} role="img" aria-label="Live price with your quotes and trades" /></Card>
      <div className="card book-card"><h2>Order book</h2>{state && <Book state={state} digits={digits} />}
        <p className="dim small">A bar on the left marks your order.</p></div>
    </div>
    <Card><div className="pads">
      <Pad label="Half-spread, ticks" hint={<><kbd>←</kbd> <kbd>→</kbd></>} value={quote.width} less="Tighter" more="Wider" on={(d) => send({ width: quote.width + d * nudge })} />
      <Pad label="Shift both quotes, ticks" hint={<><kbd>↓</kbd> <kbd>↑</kbd></>} value={quote.skew} less="Lower" more="Higher" on={(d) => send({ skew: quote.skew + d * nudge })} />
      <Pad label={`Size, × ${scenario.unit}`} hint={<kbd>1–5</kbd>} value={quote.units} less="Smaller" more="Larger" on={(d) => send({ units: quote.units + d })} />
      <div className="pad"><span className="muted small">Act now</span><div className="row">
        <button className="btn" onClick={() => send({}, true)} disabled={pos === 0}>Flatten <kbd>F</kbd></button>
        <button className="btn" onClick={() => send({ units: quote.units ? 0 : size.current })}>{quote.units ? "Pull quotes" : "Quote again"} <kbd>Space</kbd></button></div></div>
    </div></Card>
  </main>;
}

function Pad({ label, hint, value, less, more, on }: { label: string; hint: React.ReactNode; value: number; less: string; more: string; on: (d: 1 | -1) => void }) {
  return <div className="pad"><span className="muted small">{label} {hint}</span><div className="step">
    <button aria-label={less} title={less} onClick={() => on(-1)}>−</button><b aria-live="polite">{value > 0 && label.startsWith("Shift") ? `+${value}` : String(value).replace("-", "−")}</b><button aria-label={more} title={more} onClick={() => on(1)}>+</button></div></div>;
}

function Book({ state, digits }: { state: GameState; digits: number }) {
  const max = Math.max(1, ...state.bids.map((l) => l.qty), ...state.asks.map((l) => l.qty));
  const row = (l: GameState["bids"][number], side: string) => <div key={side + l.price} className={`lvl${l.mine ? " mine" : ""}`} title={l.mine ? `${count(l.ahead)} ahead of you in the queue` : undefined}>
    <i style={{ width: `${(l.qty / max) * 100}%` }} /><span>{price(l.price, digits)}</span><span>{count(l.qty)}</span></div>;
  return <div className="book"><div className="lvl dim"><span>Sellers</span><span>Quantity</span></div>{[...state.asks].reverse().map((l) => row(l, "a"))}
    <div className="lvl" style={{ padding: "8px" }}><b>{price(state.mid, digits)}</b><span className="dim">mid</span></div>
    {state.bids.map((l) => row(l, "b"))}<div className="lvl dim"><span>Buyers</span><span /></div></div>;
}

function draw(c: HTMLCanvasElement, s: Scenario, mids: number[], bids: (number | undefined)[], asks: (number | undefined)[], fills: Fill[]) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext("2d")!, css = getComputedStyle(c), v = (n: string) => css.getPropertyValue(n).trim();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const end = mids.length, from = Math.max(0, end - VIEW);
  let lo = Infinity, hi = -Infinity;
  for (let i = from; i < end; ++i) { lo = Math.min(lo, mids[i], bids[i] ?? Infinity); hi = Math.max(hi, mids[i], asks[i] ?? -Infinity); }
  const floor = s.rivalHalfTicks * s.tick * 4, centre = (lo + hi) / 2, span = Math.max(hi - lo, floor) * 1.12;
  lo = centre - span / 2; hi = centre + span / 2;
  const right = w - 74, X = (i: number) => ((i - from) / VIEW) * right, Y = (p: number) => h - 8 - ((p - lo) / (hi - lo)) * (h - 16);
  g.font = `11.5px ${v("--mono")}`; g.textBaseline = "middle"; g.lineWidth = 1;
  for (let k = 0; k <= 4; ++k) { const p = lo + ((hi - lo) * (k + 0.5)) / 5; g.strokeStyle = v("--grid"); g.beginPath(); g.moveTo(0, Y(p)); g.lineTo(right, Y(p)); g.stroke(); g.fillStyle = v("--dim"); g.fillText(price(p), right + 8, Y(p)); }
  const line = (ys: (number | undefined)[], color: string, width: number) => {
    g.strokeStyle = color; g.lineWidth = width; g.beginPath(); let pen = false;
    for (let i = from; i < end; ++i) { const y = ys[i]; if (y === undefined) { pen = false; continue; } if (pen) g.lineTo(X(i), Y(y)); else g.moveTo(X(i), Y(y)); pen = true; }
    g.stroke();
  };
  line(bids, v("--s1"), 1.5); line(asks, v("--s1"), 1.5); line(mids, v("--ink"), 2);
  for (const f of fills) {
    if (f.step < from) continue;
    const x = X(f.step), y = Y(f.price), d = f.qty > 0 ? 1 : -1;
    g.fillStyle = f.qty > 0 ? v("--good") : v("--bad"); g.strokeStyle = v("--bg"); g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, y - 7 * d); g.lineTo(x + 6, y + 5 * d); g.lineTo(x - 6, y + 5 * d); g.closePath(); g.stroke(); g.fill();
  }
}
