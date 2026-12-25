import { useEffect, useRef, useState, type ReactNode } from "react";

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, set] = useState(640);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => set(Math.max(240, e.contentRect.width)));
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

export function ticks(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export interface Series { name: string; color: string; x: ArrayLike<number>; y: ArrayLike<number>; dots?: boolean; thin?: boolean }
export interface Mark { x: number; y: number; color: string; up?: boolean; title: string }
interface Props {
  series: Series[]; label: string; height?: number; zero?: boolean; marks?: Mark[];
  fx: (v: number) => string; fy: (v: number) => string; xTitle?: string; guide?: { x: number; name: string }; xTicks?: number[]; legend?: ReactNode;
}

/** Line chart with a crosshair that reads every series at the nearest x. */
export function LineChart({ series, label, height = 260, zero, marks = [], fx, fy, xTitle, guide, xTicks, legend }: Props) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const m = { l: 62, r: 14, t: 10, b: xTitle ? 40 : 24 };
  let x0 = Infinity, x1 = -Infinity, y0 = zero ? 0 : Infinity, y1 = zero ? 0 : -Infinity;
  for (const s of series) for (let i = 0; i < s.x.length; ++i) {
    if (!Number.isFinite(s.y[i])) continue;
    x0 = Math.min(x0, s.x[i]); x1 = Math.max(x1, s.x[i]); y0 = Math.min(y0, s.y[i]); y1 = Math.max(y1, s.y[i]);
  }
  for (const k of marks) { y0 = Math.min(y0, k.y); y1 = Math.max(y1, k.y); }
  if (!(x1 > x0)) return null;
  const pad = (y1 - y0 || 1) * 0.06; y0 -= pad; y1 += pad;
  const X = (v: number) => m.l + ((v - x0) / (x1 - x0)) * (width - m.l - m.r);
  const Y = (v: number) => height - m.b - ((v - y0) / (y1 - y0)) * (height - m.t - m.b);
  const nearest = (s: Series, x: number) => {
    let lo = 0, hi = s.x.length - 1;
    while (lo < hi) { const k = (lo + hi) >> 1; if (s.x[k] < x) lo = k + 1; else hi = k; }
    return lo > 0 && x - s.x[lo - 1] < s.x[lo] - x ? lo - 1 : lo;
  };
  const path = (s: Series) => {
    const stride = Math.max(1, Math.floor(s.x.length / 900));
    let d = "", pen = false;
    for (let i = 0; i < s.x.length; i = i === s.x.length - 1 ? i + 1 : Math.min(i + stride, s.x.length - 1)) {
      if (!Number.isFinite(s.y[i])) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${X(s.x[i]).toFixed(1)} ${Y(s.y[i]).toFixed(1)}`; pen = true;
    }
    return d;
  };
  const at = hover === null ? null : series[0].x[nearest(series[0], hover)];
  return (
    <div className="stack" style={{ gap: 8 }}>
      {(legend || series.length > 1) && <div className="legend">{series.length > 1 && series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}{legend}</div>}
      <div className="chart" ref={ref} onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover(x0 + ((e.clientX - b.left - m.l) / (width - m.l - m.r)) * (x1 - x0)); }}>
        <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={label}>
          {ticks(y0, y1, Math.max(3, Math.round(height / 60))).map((t) => <g key={t}>
            <line x1={m.l} x2={width - m.r} y1={Y(t)} y2={Y(t)} stroke={t === 0 && zero ? "var(--dim)" : "var(--grid)"} />
            <text x={m.l - 8} y={Y(t) + 4} textAnchor="end">{fy(t)}</text></g>)}
          {(xTicks ?? ticks(x0, x1, Math.max(3, Math.floor(width / 130)))).map((t) => <text key={t} x={X(t)} y={height - m.b + 17} textAnchor="middle">{fx(t)}</text>)}
          {xTitle && <text x={(m.l + width - m.r) / 2} y={height - 4} textAnchor="middle">{xTitle}</text>}
          {guide && <g><line x1={X(guide.x)} x2={X(guide.x)} y1={m.t} y2={height - m.b} stroke="var(--dim)" strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={X(guide.x) + 6} y={m.t + 10}>{guide.name}</text></g>}
          {series.map((s) => <path key={s.name} d={path(s)} fill="none" stroke={s.color} strokeWidth={s.thin ? 1.25 : 2} strokeLinejoin="round" />)}
          {series.filter((s) => s.dots).map((s) => Array.from(s.x, (x, i) => Number.isFinite(s.y[i]) && <circle key={s.name + i} cx={X(x)} cy={Y(s.y[i])} r={4} fill={s.color} stroke="var(--bg)" strokeWidth={2} />))}
          {marks.map((k, i) => { const x = X(k.x), y = Y(k.y), d = k.up ? 1 : -1;
            return <path key={i} d={`M${x} ${y - 5 * d}L${x + 5} ${y + 4 * d}L${x - 5} ${y + 4 * d}Z`} fill={k.color} stroke="var(--bg)" strokeWidth={1}><title>{k.title}</title></path>; })}
          {at !== null && at >= x0 && at <= x1 && <line x1={X(at)} x2={X(at)} y1={m.t} y2={height - m.b} stroke="var(--dim)" />}
        </svg>
        {at !== null && <div className="tip" style={{ top: 8, ...(X(at) > width / 2 ? { right: width - X(at) + 10 } : { left: X(at) + 10 }) }}>
          <span className="dim">{fx(at)}</span>
          {series.map((s) => { const v = s.y[nearest(s, at)]; return Number.isFinite(v) && <span key={s.name}><i style={{ background: s.color }} />{s.name}: <b>{fy(v)}</b></span>; })}
        </div>}
      </div>
    </div>
  );
}

/** Running total from the first part to the last: each bar starts where the previous one ended. */
export function Waterfall({ parts, total, fmt }: { parts: { name: string; value: number; hint: string }[]; total: { name: string; value: number }; fmt: (v: number) => string }) {
  let run = 0;
  const bars = parts.map((p) => { const from = run; run += p.value; return { ...p, from, to: run }; });
  const lo = Math.min(0, total.value, ...bars.map((b) => b.to)), hi = Math.max(0, total.value, ...bars.map((b) => b.to));
  const at = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const bar = (a: number, b: number) => ({ left: `${at(Math.min(a, b))}%`, width: `${Math.abs(at(b) - at(a))}%`, background: b >= a ? "var(--good)" : "var(--bad)" });
  const track = { "--zero": `${at(0)}%` } as React.CSSProperties;
  return <div className="wf">
    {bars.map((b) => <div className="wf-row" key={b.name} title={b.hint}><span>{b.name}</span><div className="wf-track" style={track}><i style={bar(b.from, b.to)} /></div><span className="n mono">{fmt(b.value)}</span></div>)}
    <div className="wf-row total"><span>{total.name}</span><div className="wf-track" style={track}><i style={bar(0, total.value)} /></div><span className="n mono">{fmt(total.value)}</span></div>
  </div>;
}

/** Means with 95% confidence intervals on one scale. */
export function Intervals({ rows, fmt }: { rows: { name: string; color: string; mean: number; se: number }[]; fmt: (v: number) => string }) {
  const [ref, width] = useWidth();
  const lo = Math.min(0, ...rows.map((r) => r.mean - 2.2 * r.se)), hi = Math.max(0, ...rows.map((r) => r.mean + 2.2 * r.se));
  const left = width < 480 ? 122 : 150, X = (v: number) => left + ((v - lo) / (hi - lo || 1)) * (width - left - 24), H = 38;
  return <div className="chart" ref={ref}><svg viewBox={`0 0 ${width} ${rows.length * H + 26}`} height={rows.length * H + 26} role="img" aria-label="Average net P&L with 95% confidence intervals">
    {ticks(lo, hi, Math.max(2, Math.floor((width - left) / 100))).map((t) => <g key={t}><line x1={X(t)} x2={X(t)} y1={0} y2={rows.length * H} stroke={t === 0 ? "var(--dim)" : "var(--grid)"} /><text x={X(t)} y={rows.length * H + 18} textAnchor="middle">{fmt(t)}</text></g>)}
    {rows.map((r, i) => { const y = i * H + H / 2; return <g key={r.name}><title>{`${r.name}: ${fmt(r.mean)}, 95% interval ${fmt(r.mean - 1.96 * r.se)} to ${fmt(r.mean + 1.96 * r.se)}`}</title>
      <rect x={0} y={y - H / 2} width={width} height={H} fill="transparent" />
      <text x={0} y={y + 4} style={{ fill: "var(--ink)" }}>{r.name}</text>
      <line x1={X(r.mean - 1.96 * r.se)} x2={X(r.mean + 1.96 * r.se)} y1={y} y2={y} stroke={r.color} strokeWidth={2} />
      <circle cx={X(r.mean)} cy={y} r={5} fill={r.color} stroke="var(--bg)" strokeWidth={2} /></g>; })}
  </svg></div>;
}
