// The WebAssembly engine must reproduce the native engine bit for bit (tests/golden.txt).
import { readFileSync } from "node:fs";
import createEngine from "../build-wasm/twoway.js";

const e = await createEngine();
const c = (step, width, skew, units, flatten) => ({ step, width, skew, units, flatten });
const cmds = [c(10, 9, 0, 1, false), c(900, 12, 3, 2, false), c(2000, 7, -4, 1, false),
  c(2500, 8, 0, 1, true), c(3500, 10, 0, 0, false), c(4000, 6, 1, 3, false)];
let bad = 0, n = 0;
for (const line of readFileSync(new URL("./golden.txt", import.meta.url), "utf8").trim().split(/\r?\n/)) {
  const [id, kind, sum, fills] = line.split(" ");
  const r = kind === "replay" ? e.replay(id, 20261225, cmds, null, false) : e.runStrategy(id, 20261225, kind, null, null, false);
  ++n;
  if (r.error || r.checksum !== Number(sum) || r.fillCount !== Number(fills)) { ++bad; console.error("mismatch", line, r.error ?? r.checksum); }
}
const t = performance.now();
for (let i = 0; i < 200; ++i) e.replay("midcap", i, cmds, null, false);
console.log(`${n - bad}/${n} match native; one replay takes ${((performance.now() - t) / 200).toFixed(2)} ms`);
process.exit(bad ? 1 : 0);
