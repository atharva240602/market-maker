import { beforeAll, describe, expect, it } from "vitest";
import { analyse, sampleChain } from "../shared/analytics";
import { dateFromName, fromUpstox, optionBreakeven, parseNseCsv, yearsToExpiry } from "../shared/chain";
import createEngine, { type Engine } from "../shared/engine/twoway.js";
import { chainRequest, commands, nickname } from "../worker/src/validate";

const NOW = Date.parse("2026-12-28T10:00:00+05:30");
let engine: Engine;
beforeAll(async () => { engine = await createEngine(); });

// Layout of NSE's "Download (.csv)" file: a CALLS/PUTS banner, then mirrored columns around STRIKE.
const CSV = `CALLS,,PUTS
,OI,CHNG IN OI,VOLUME,IV,LTP,CHNG,BID QTY,BID,ASK,ASK QTY,STRIKE,BID QTY,BID,ASK,ASK QTY,CHNG,LTP,IV,VOLUME,CHNG IN OI,OI,
,"1,234",5,"10,000",12.5,"1,100.50",-3,75,"1,099.00","1,102.00",150,"24,000.00",75,40.10,40.40,75,1,40.25,13,"2,000",1,"5,678",
,-,-,-,-,-,-,-,-,-,-,"24,050.00",75,45.00,45.50,75,1,45.25,13,100,1,200,`;

describe("NSE file", () => {
  const c = parseNseCsv(CSV, "option-chain-ED-NIFTY-05-Jan-2027.csv");
  it("reads quotes with commas, dashes and mirrored columns", () => {
    expect(c.rows).toHaveLength(2);
    expect(c.rows[0]).toMatchObject({ strike: 24000, call: { bid: 1099, ask: 1102, ltp: 1100.5, oi: 1234 }, put: { bid: 40.1, ask: 40.4, oi: 5678 } });
    expect(c.rows[1].call.bid).toBe(0);
  });
  it("takes symbol and expiry from the file name", () => {
    expect([c.underlying, c.expiry]).toEqual(["NIFTY", "2027-01-05"]);
    expect(dateFromName("random.csv")).toBeNull();
  });
  it("rejects other files", () => {
    expect(() => parseNseCsv("a,b\n1,2")).toThrow(/STRIKE/);
    expect(() => parseNseCsv("LTP,STRIKE,LTP\n1,2,3")).toThrow(/bid and ask/);
  });
});

it("reads the broker response", () => {
  const side = (b: number) => ({ market_data: { ltp: b, volume: 1, oi: 750, bid_price: b, ask_price: b + 1 } });
  const c = fromUpstox({ status: "success", data: [{ expiry: "2027-01-05", strike_price: 25000, underlying_spot_price: 25010.5, call_options: side(100), put_options: side(90) }] }, "NIFTY");
  expect(c).toMatchObject({ spot: 25010.5, expiry: "2027-01-05", rows: [{ strike: 25000, call: { bid: 100, ask: 101 }, put: { bid: 90 } }] });
  expect(() => fromUpstox({ data: [] }, "NIFTY")).toThrow();
});

it("counts time to 15:30 IST on expiry day", () => {
  expect(yearsToExpiry("2026-12-28", NOW)).toBeCloseTo(5.5 / 24 / 365, 10);
  expect(yearsToExpiry("2026-12-01", NOW)).toBe(0);
});

describe("chain analysis", () => {
  it("recovers the forward and volatility the sample was built from", () => {
    const c = sampleChain(engine, NOW), a = analyse(engine, c, 0.06, NOW, 250);
    const forward = 25000 * Math.exp((0.06 - 0.012) * a.years);
    expect(Math.abs(a.forward - forward)).toBeLessThan(1);
    expect(a.atmVol).toBeCloseTo(0.125, 2);
    for (const p of a.smile) { expect(p.bidIv).toBeLessThanOrEqual(p.midIv); expect(p.askIv).toBeGreaterThanOrEqual(p.midIv); }
  });
  it("gives a call and a put at one strike the same volatility", () => {
    const a = analyse(engine, sampleChain(engine, NOW), 0.06, NOW, 250);
    const [c, p] = ["call", "put"].map((t) => a.contracts.find((x) => x.strike === 25000 && x.type === t)!);
    expect(Math.abs(c.iv - p.iv)).toBeLessThan(0.002);
    expect(c.delta - p.delta).toBeCloseTo(Math.exp(-0.06 * a.years), 2);
  });
  it("refuses an expired chain", () => {
    const c = { ...sampleChain(engine, NOW), expiry: "2026-01-01" };
    expect(() => analyse(engine, c, 0.06, NOW, 250)).toThrow(/expired/);
  });
  it("charges options on premium", () => expect(optionBreakeven(100)).toBeCloseTo(0.2371, 3));
});

describe("input validation", () => {
  it("accepts real names and rejects markup", () => {
    expect(nickname("  Atharva  N ")).toBe("Atharva N");
    expect(nickname("अथर्व")).toBe("अथर्व");
    for (const bad of ["a", "<b>hi</b>", "x".repeat(17), 5]) expect(() => nickname(bad)).toThrow();
  });
  it("rejects malformed command lists", () => {
    expect(commands([[0, 8, 0, 1, 0], [5, 9, -2, 0, 1]], 4500)).toHaveLength(2);
    for (const bad of [[[5, 8, 0, 1, 0], [4, 8, 0, 1, 0]], [[0, 8, 0, 9, 0]], [[0, 8.5, 0, 1, 0]], [[4500, 8, 0, 1, 0]], "x", Array(1501).fill([0, 8, 0, 1, 0])])
      expect(() => commands(bad, 4500)).toThrow();
  });
  it("only forwards known underlyings", () => {
    expect(() => chainRequest({ underlying: "constructor", expiry: "current_week" })).toThrow();
    expect(() => chainRequest({ underlying: "NIFTY", expiry: "x&y=1" })).toThrow();
  });
});
