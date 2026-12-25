// Shapes returned by the C++ engine and the API. Shared by the site and the Worker.
export type Strategy = "fixed" | "skew" | "as" | "flow";
export type Who = "noise" | "informed" | "rival" | "taken";

export interface Market {
  id: string; name: string; currency: string; symbol: string; locale: string; exchange: string;
  taxName: string; feesAsOf: string; sessionMinutes: number; tradingDays: number;
}
export interface Fees { taxBuy: number; taxSell: number; exchange: number; regulator: number; stampBuy: number; gst: number }
export interface Scenario {
  market: Market; id: string; name: string; blurb: string; ranked: boolean;
  spot: number; tick: number; unit: number; maxUnits: number; steps: number; minutes: number; latency: number;
  dailyVol: number; newsRate: number; newsHalfLife: number; arrival: number; informed: number;
  rivalHalfTicks: number; breakeven: number; fees: Fees;
}
export interface Command { step: number; width: number; skew: number; units: number; flatten: boolean }
export interface Overrides { informed?: number; dailyVol?: number; newsHalfLife?: number; newsRate?: number; spot?: number; noFees?: number }
export interface Params { width: number; skew: number; gamma: number; k: number; lean: number; widen: number; units: number }

export interface Bucket { spread: number; adverse: number; inventory: number; fills: number }
export interface Attribution { horizon: number; total: Bucket; by: Bucket[]; closing: number; fees: number; net: number }
export interface Fill { step: number; qty: number; price: number; mid: number; fee: number; value?: number; who?: Who }
export interface RoundSummary {
  pnl: Attribution; fees: Record<"tax" | "exchange" | "regulator" | "stamp" | "gst", number>;
  tradedValue: number; maxDrawdown: number; meanAbsInventory: number; marketTrades: number; fillCount: number; checksum: number;
}
export interface RoundResult extends RoundSummary {
  fills: Fill[]; byHorizon: Attribution[];
  equity: Float64Array; inventory: Float64Array; mid: Float64Array; value: Float64Array;
}
export interface Level { price: number; qty: number; mine: number; ahead: number }
export interface GameState {
  step: number; mid: number; flow: number; position: number; equity: number; fees: number; fills: number;
  bid?: number; ask?: number; bids: Level[]; asks: Level[];
}
export interface Stat { mean: number; se: number }
export interface BatchResult {
  sessions: number; winRate: number; netSd: number; nets: Float64Array;
  net: Stat; spread: Stat; adverse: Stat; inventory: Stat; closing: Stat; fees: Stat; fills: Stat; absInventory: Stat;
}

/** The bot every ranked round is scored against, on the same seed. */
export const BENCHMARK: Strategy = "skew";
export const STEPS_PER_SECOND = 25;
export const MAX_COMMANDS = 1500;

/** Commands travel and are stored as [step, width, skew, units, flatten]. */
export type PackedCommand = [number, number, number, number, 0 | 1];
export const pack = (c: Command): PackedCommand => [c.step, c.width, c.skew, c.units, c.flatten ? 1 : 0];
export const unpack = ([step, width, skew, units, f]: PackedCommand): Command => ({ step, width, skew, units, flatten: f === 1 });

export interface StartedRound { id: string; seed: number; scenario: string }
export interface FinishedRound {
  id: string; scenario: string; seed: number; nickname: string; commands: PackedCommand[];
  net: number; benchmark: number; edge: number; fills: number; checksum: number; finishedAt: number; rank?: number;
}
export interface LeaderRow { id: string; nickname: string; net: number; benchmark: number; edge: number; fills: number; finishedAt: number }
