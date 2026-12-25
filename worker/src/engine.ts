import createEngine, { type Engine } from "../../shared/engine/twoway.js";
import wasm from "../../shared/engine/twoway.wasm";

let engine: Promise<Engine> | undefined;

/** Workers can't compile WebAssembly at run time, so hand the engine its precompiled module. */
export function getEngine(): Promise<Engine> {
  engine ??= createEngine({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(wasm, imports);
      done(instance);
      return instance.exports;
    },
  });
  return engine;
}
