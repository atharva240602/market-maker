import { createContext, useContext } from "react";
import createEngine, { type Engine, type Failure } from "../../shared/engine/twoway.js";
import wasmUrl from "../../shared/engine/twoway.wasm?url";
import type { Scenario } from "../../shared/types";

export const loadEngine = () => createEngine({ locateFile: () => wasmUrl });

export function ok<T extends object>(r: T | Failure): T {
  if ("error" in r && typeof r.error === "string") throw new Error(r.error);
  return r as T;
}

export const EngineContext = createContext<{ engine: Engine; scenarios: Scenario[] } | null>(null);
export function useEngine() {
  const v = useContext(EngineContext)!;
  return { ...v, byId: (id: string) => v.scenarios.find((s) => s.id === id) };
}

export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  } catch { throw new Error("The server can't be reached."); }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error ?? "The server can't be reached.");
  return data as T;
}
