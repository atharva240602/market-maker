// End-to-end check of a running server: node scripts/api-check.mjs http://127.0.0.1:5530
// Needs MIN_ROUND_SECONDS=1 in .dev.vars, so use it against a local server only.
import assert from "node:assert/strict";
import createEngine from "../shared/engine/twoway.js";
const base = process.argv[2] ?? "http://127.0.0.1:5530";
const call = async (path, body, headers = {}) => {
  const r = await fetch(base + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return [r.status, await r.json()];
};
const engine = await createEngine();
const cmds = [[0, 8, 0, 1, 0], [700, 9, 3, 2, 0], [2200, 8, 0, 1, 1]];

const [s0, round] = await call("/api/rounds", { scenario: "midcap" });
assert.equal(s0, 201);
assert.equal((await call(`/api/rounds/${round.id}/finish`, { nickname: "Tester", commands: cmds }))[0], 400, "too fast");
await new Promise((r) => setTimeout(r, 1300));
assert.equal((await call(`/api/rounds/${round.id}`))[0], 404, "unfinished rounds are private");
assert.equal((await call(`/api/rounds/${round.id}/finish`, { nickname: "<b>", commands: cmds }))[0], 400);
const [s1, done] = await call(`/api/rounds/${round.id}/finish`, { nickname: "Tester", commands: cmds, net: 1e9 });
assert.equal(s1, 200, JSON.stringify(done));
const local = engine.replay("midcap", round.seed, cmds.map(([step, width, skew, units, f]) => ({ step, width, skew, units, flatten: !!f })), null, false);
assert.equal(done.checksum, local.checksum, "server and local replays agree");
assert.equal(done.net, local.pnl.net, "a claimed score is ignored");
assert.equal(done.edge, done.net - engine.runStrategy("midcap", round.seed, "skew", null, null, false).pnl.net);
assert.equal((await call(`/api/rounds/${round.id}/finish`, { nickname: "Tester", commands: cmds }))[0], 409, "one submission");
assert.deepEqual((await call(`/api/rounds/${round.id}`))[1].commands, cmds);
assert.ok((await call("/api/leaderboard?scenario=midcap"))[1].some((r) => r.id === round.id));
assert.equal((await call("/api/rounds", { scenario: "practice" }))[0], 400);
assert.equal((await call("/api/rounds", { scenario: "midcap" }, { origin: "https://evil.example" }))[0], 403);
assert.equal((await call("/api/chain", { underlying: "NIFTY", expiry: "current_week" }))[0], 400, "token required");
assert.equal((await call("/api/nope"))[0], 404);
console.log("API checks passed");
