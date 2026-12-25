#!/usr/bin/env bash
# Compiles the C++ engine to WebAssembly and copies it to where the site and Worker import it.
# Needs cmake and emcmake on PATH (CI installs both).
set -euo pipefail
cd "$(dirname "$0")/.."
generator=()
case "$(uname -s)" in MINGW*|MSYS*) generator=(-G "MinGW Makefiles");; esac
emcmake cmake -S engine -B engine/build-wasm "${generator[@]}" -DCMAKE_BUILD_TYPE=Release
cmake --build engine/build-wasm -j 4
mkdir -p shared/engine
cp engine/build-wasm/twoway.js engine/build-wasm/twoway.wasm shared/engine/
