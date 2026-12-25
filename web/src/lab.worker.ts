import { loadEngine } from "./engine";
import type { Overrides, Params, Strategy } from "../../shared/types";

export interface Job { key: number; scenario: string; strategy: Strategy; params: Partial<Params> | null; overrides: Overrides | null; seed: number; sessions: number }
const engine = loadEngine();
self.onmessage = async (e: MessageEvent<Job>) => {
  const j = e.data;
  try { self.postMessage({ key: j.key, result: (await engine).batch(j.scenario, j.strategy, j.params, j.overrides, j.seed, j.sessions) }); }
  catch (x) { self.postMessage({ key: j.key, result: { error: String(x) } }); }
};
