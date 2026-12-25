import { MAX_COMMANDS, type PackedCommand } from "../../shared/types";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function nickname(v: unknown): string {
  const s = typeof v === "string" ? v.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (!/^[\p{L}\p{M}\p{N} _.-]{2,16}$/u.test(s)) throw new HttpError(400, "Use 2 to 16 letters or numbers for the nickname.");
  return s;
}

const between = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

export function commands(v: unknown, steps: number): PackedCommand[] {
  if (!Array.isArray(v) || v.length > MAX_COMMANDS) throw new HttpError(400, "Too many commands.");
  let last = 0;
  for (const c of v) {
    const ok = Array.isArray(c) && c.length === 5 && between(c[0], last, steps - 1) && between(c[1], 1, 400) &&
      between(c[2], -400, 400) && between(c[3], 0, 5) && between(c[4], 0, 1);
    if (!ok) throw new HttpError(400, "A command is malformed.");
    last = c[0];
  }
  return v as PackedCommand[];
}

export const UNDERLYINGS: Record<string, string> = { NIFTY: "NSE_INDEX|Nifty 50", BANKNIFTY: "NSE_INDEX|Nifty Bank" };
const EXPIRIES = ["current_week", "next_week", "current_month", "next_month"];

export function chainRequest(body: any): { underlying: string; key: string; expiry: string } {
  const underlying = String(body?.underlying ?? "");
  const expiry = String(body?.expiry ?? "");
  if (!Object.hasOwn(UNDERLYINGS, underlying)) throw new HttpError(400, "Choose NIFTY or BANKNIFTY.");
  if (!EXPIRIES.includes(expiry) && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) throw new HttpError(400, "Choose a valid expiry.");
  return { underlying, key: UNDERLYINGS[underlying], expiry };
}
