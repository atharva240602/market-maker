import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { OptionInput } from "../../../shared/engine/twoway.js";
import { LineChart } from "../charts";
import { useEngine } from "../engine";
import { Card, count, NumberField, Oops, price, Seg, Stat } from "../ui";

const GREEKS = { price: "Value", delta: "Delta", gamma: "Gamma", vega: "Vega", theta: "Theta" } as const;

export default function Pricer() {
  const { engine } = useEngine(), [query] = useSearchParams();
  const q = (k: string, d: number) => { const v = Number(query.get(k)); return query.has(k) && Number.isFinite(v) ? v : d; };
  const fromChain = query.has("bid"), bid = q("bid", 0), ask = q("ask", 0);
  const [o, setO] = useState<OptionInput>(() => ({ type: query.get("type") === "put" ? "put" : "call", spot: q("spot", 25000), strike: q("strike", 25000), rate: q("rate", 0.06), dividend: q("dividend", 0.012), vol: q("vol", 0.13), expiry: q("days", 30) / 365 }));
  const [show, setShow] = useState<keyof typeof GREEKS>("price");
  const set = (p: Partial<OptionInput>) => setO((x) => ({ ...x, ...p }));

  const r = useMemo(() => {
    const bs = engine.blackScholes(o), tree = engine.binomial(o, 1000);
    const mc = engine.monteCarlo({ ...o, contract: "european", paths: 400_000, steps: 1, seed: 42, antithetic: true, controlVariate: true });
    const width = Math.max(0.03, 3 * o.vol * Math.sqrt(o.expiry));
    return { bs, tree, mc, curve: engine.spotCurve(o, o.spot * Math.max(0.05, 1 - width), o.spot * (1 + width), 161, 0) };
  }, [engine, o]);
  const bad = r.tree.error ?? r.mc.error;
  const y = show === "vega" ? r.curve.vega.map((v) => v / 100) : show === "theta" ? r.curve.theta.map((v) => v / 365) : r.curve[show];
  const digits = show === "gamma" ? 5 : show === "delta" ? 2 : 1;
  const signed = (v: number, d: number) => v.toFixed(d).replace("-", "−");

  return <main className="page"><div><h1>Option pricer</h1><p className="lede">Prices one contract three independent ways. If they agree, you can trust the number.</p></div>
    <div className="side">
      <Card title="Contract"><Seg label="Type" value={o.type} options={[["call", "Call"], ["put", "Put"]]} onChange={(type) => set({ type })} />
        <NumberField label={fromChain ? "Forward price" : "Underlying price"} value={o.spot} min={0.01} onChange={(spot) => set({ spot })} /><NumberField label="Strike" value={o.strike} min={0.01} onChange={(strike) => set({ strike })} />
        <NumberField label="Volatility, % a year" value={+(o.vol * 100).toFixed(3)} min={0.1} max={500} onChange={(v) => set({ vol: v / 100 })} /><NumberField label="Days to expiry" value={+(o.expiry * 365).toFixed(3)} min={0.01} max={3650} onChange={(d) => set({ expiry: d / 365 })} />
        <NumberField label="Interest rate, %" value={+(o.rate * 100).toFixed(3)} min={0} max={50} onChange={(v) => set(fromChain ? { rate: v / 100, dividend: v / 100 } : { rate: v / 100 })} />
        {!fromChain && <NumberField label="Dividend yield, %" value={+(o.dividend * 100).toFixed(3)} min={0} max={50} onChange={(v) => set({ dividend: v / 100 })} />}
        {fromChain && <p className="dim small">Priced from the chain's forward, so dividends are already included. <Link to="/options">Back to the chain</Link></p>}</Card>
      <div className="stack" style={{ gap: 20 }}>
        {bad ? <Oops>{bad}</Oops> : <>
          <div className="stats"><Stat label="value" value={`₹${price(r.bs.price)}`} /><Stat label="delta" value={signed(r.bs.delta, 3)} /><Stat label="gamma" value={r.bs.gamma.toFixed(5)} /><Stat label="vega, per vol point" value={price(r.bs.vega / 100)} /><Stat label="theta, per day" value={signed(r.bs.theta / 365, 2)} /></div>
          {fromChain && <p className="note">The quote is ₹{price(bid)} to ₹{price(ask)}. {r.bs.price >= bid && r.bs.price <= ask ? "The model value sits inside it." : r.bs.price < bid ? "The model value is below the bid." : "The model value is above the ask."}</p>}
          <Card title="Across underlying prices" aside={<Seg label="Measure" value={show} options={Object.entries(GREEKS) as [keyof typeof GREEKS, string][]} onChange={setShow} />}>
            <LineChart zero label={`${GREEKS[show]} against the underlying price`} fx={(v) => count(v)} fy={(v) => signed(v, digits)} xTitle="Underlying price" guide={{ x: o.spot, name: "Now" }}
              series={show === "price" ? [{ name: "Value now", color: "var(--s1)", x: r.curve.spot, y }, { name: "Value at expiry", color: "var(--s2)", x: r.curve.spot, y: r.curve.payoff }] : [{ name: GREEKS[show], color: "var(--s1)", x: r.curve.spot, y }]} /></Card>
          <Card title="Three methods"><table><thead><tr><th>Method</th><th className="n">Value</th><th className="n">Difference</th></tr></thead><tbody>
            <tr><td>Black–Scholes formula</td><td className="n">{price(r.bs.price, 4)}</td><td className="n">–</td></tr>
            <tr><td>Binomial tree, 1,000 steps</td><td className="n">{price(r.tree.european, 4)}</td><td className="n">{signed(r.tree.european - r.bs.price, 4)}</td></tr>
            <tr><td>Monte Carlo, 400,000 paths (± {price(1.96 * r.mc.stdError, 4)})</td><td className="n">{price(r.mc.price, 4)}</td><td className="n">{signed(r.mc.price - r.bs.price, 4)}</td></tr></tbody></table>
            <p className="dim small">NSE options can only be exercised at expiry, so these are European prices. The same tree gives ₹{price(r.tree.american)} if early exercise were allowed, as it is for US shares.</p></Card></>}
      </div></div></main>;
}
