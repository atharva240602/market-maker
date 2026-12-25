import type { Attribution, BatchResult, Command, Fill, GameState, Overrides, Params, RoundResult, RoundSummary, Scenario, Strategy } from "../types";

export interface Failure { error: string }
export interface Game {
  command(width: number, skew: number, units: number, flatten: boolean): void;
  advance(steps: number): void;
  done(): boolean;
  step(): number;
  state(): GameState;
  mids(from: number): Float64Array;
  fills(from: number): Fill[];
  delete(): void;
}
export interface OptionInput {
  type: "call" | "put"; spot: number; strike: number; rate: number; dividend: number; vol: number; expiry: number;
}
export interface McInput extends OptionInput {
  contract: "european" | "asian"; paths: number; steps: number; seed: number; antithetic: boolean; controlVariate: boolean;
}
export interface ParityFit { discount: number; forward: number; rate: number; dividend: number; r2: number; rmse: number; rateSe: number; forwardSe: number; n: number }

export interface Engine {
  scenarios(): Scenario[];
  replay(id: string, seed: number, commands: Command[], overrides: Overrides | null, full: true): RoundResult | Failure;
  replay(id: string, seed: number, commands: Command[], overrides: Overrides | null, full: false): RoundSummary | Failure;
  runStrategy(id: string, seed: number, strategy: Strategy, params: Partial<Params> | null, overrides: Overrides | null, full: true): RoundResult | Failure;
  runStrategy(id: string, seed: number, strategy: Strategy, params: Partial<Params> | null, overrides: Overrides | null, full: false): RoundSummary | Failure;
  batch(id: string, strategy: Strategy, params: Partial<Params> | null, overrides: Overrides | null, firstSeed: number, sessions: number): BatchResult | Failure;
  tunedParams(id: string, strategy: Strategy): Params;
  Game: new (id: string, seed: number, overrides: Overrides | null) => Game;

  blackScholes(o: OptionInput): { price: number; delta: number; gamma: number; vega: number; theta: number; rho: number };
  impliedVol(o: OptionInput, price: number): { vol: number };
  monteCarlo(o: McInput): { price: number; stdError: number; ciLow: number; ciHigh: number; varianceReduction: number; elapsedMs: number; error?: string };
  binomial(o: OptionInput, steps: number): { european: number; american: number; error?: string };
  spotCurve(o: OptionInput, min: number, max: number, n: number, treeSteps: number): Record<"spot" | "price" | "delta" | "gamma" | "vega" | "theta" | "payoff", Float64Array>;
  parity(pairs: { strike: number; callMid: number; putMid: number; callSpread: number; putSpread: number }[], spot: number, expiry: number, american: boolean): { naive: ParityFit; fit: ParityFit; error?: string };
  impliedVols(o: OptionInput, quotes: { type: "C" | "P"; strike: number; price: number }[], american: boolean, steps: number): Float64Array;
}
export type { Attribution };
declare const createEngine: (module?: object) => Promise<Engine>;
export default createEngine;
