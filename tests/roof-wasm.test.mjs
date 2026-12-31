// Runs every test in roof.test.mjs again with simulate() switched to shade.wasm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { useNative, nativeActive } from '../engine.js';
import { loadShade } from '../shade.js';

const wasmPath = process.env.SHADE_WASM || fileURLToPath(new URL('../shade.wasm', import.meta.url));
assert.ok(useNative(await loadShade(readFileSync(wasmPath))), 'shade.wasm was refused');
await import('./roof.test.mjs');
test.after(() => assert.ok(nativeActive(), 'simulate() fell back to JavaScript during the run'));
