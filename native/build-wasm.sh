#!/bin/sh
# Builds ../shade.wasm from the C++ sources with clang and wasm-ld (LLVM 18), no
# Emscripten or WASI needed. Usage: native/build-wasm.sh [output]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-"$here/../shade.wasm"}
if [ -z "${CXX:-}" ]; then
  if command -v clang++-18 >/dev/null 2>&1; then CXX=clang++-18; else CXX=clang++; fi
fi
"$CXX" --target=wasm32 -std=c++17 -O3 -nostdlib -ffreestanding -fno-exceptions -fno-rtti \
  -ffp-contract=off -fno-builtin -g0 \
  -Wall -Wextra -Werror \
  -Wl,--no-entry -Wl,--strip-all -Wl,--initial-memory=131072 -Wl,-z,stack-size=32768 \
  -o "$out" "$here/src/shade.cpp" "$here/src/wasm_api.cpp"
echo "built $out ($(wc -c < "$out") bytes)"
