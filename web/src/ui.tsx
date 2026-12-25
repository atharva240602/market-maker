import type { ReactNode } from "react";
import type { Strategy, Who } from "../../shared/types";

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export const money = (v: number, sign = false) => {
  const r = Math.round(v);
  return `${r < 0 ? "−" : sign && r > 0 ? "+" : ""}₹${inr.format(Math.abs(r))}`;
};
export const price = (v: number, digits = 2) => v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const count = (v: number) => inr.format(v);
export const pct = (v: number, digits = 1) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "–");
export const tone = (v: number) => (Math.round(v) > 0 ? "good" : Math.round(v) < 0 ? "bad" : "");

export const STRATEGY: Record<Strategy, { name: string; what: string; color: string }> = {
  fixed: { name: "Fixed spread", what: "Same width all day, whatever it holds.", color: "var(--s4)" },
  skew: { name: "Inventory skew", what: "Shifts both quotes to sell when long and buy when short.", color: "var(--s2)" },
  as: { name: "Avellaneda–Stoikov", what: "The textbook model: width and shift from risk aversion and volatility.", color: "var(--s1)" },
  flow: { name: "Flow-aware", what: "Also moves with recent one-sided trading, in case it is informed.", color: "var(--s3)" },
};
export const STRATEGIES = Object.keys(STRATEGY) as Strategy[];
export const WHO: Record<Who, { name: string; color: string }> = {
  noise: { name: "Uninformed trader", color: "var(--s1)" },
  informed: { name: "Informed trader", color: "var(--s2)" },
  rival: { name: "Faster market maker", color: "var(--s4)" },
  taken: { name: "You, flattening", color: "var(--dim)" },
};

export function Card({ title, aside, children }: { title?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return <section className="card">{title && <div className="card-head"><h2>{title}</h2>{aside && <div className="dim small">{aside}</div>}</div>}{children}</section>;
}
export function Stat({ label, value, tone: t = "" }: { label: string; value: ReactNode; tone?: string }) {
  return <div className="stat"><b className={t}>{value}</b><span>{label}</span></div>;
}
export function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, name]) =>
    <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}</div>;
}
export function NumberField({ label, value, onChange, step = "any", min, max }: { label: string; value: number; onChange: (v: number) => void; step?: number | "any"; min?: number; max?: number }) {
  return <label className="field">{label}<input type="number" defaultValue={value} key={label} step={step} min={min} max={max}
    onChange={(e) => { const v = e.target.valueAsNumber; if (Number.isFinite(v) && (min === undefined || v >= min) && (max === undefined || v <= max)) onChange(v); }} /></label>;
}
export const Oops = ({ children }: { children: ReactNode }) => <p className="error" role="alert">{children}</p>;
