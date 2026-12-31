// Times one simulate() call, JavaScript against shade.wasm, on roofs of growing size.
// Usage: node bench/simulate.mjs [runs]   (npm run bench)
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { layout, simulate, useNative, difference } from '../engine.js';
import { loadShade } from '../shade.js';

const runs = Number(process.argv[2]) || 21;
const kernel = await loadShade(readFileSync(new URL('../shade.wasm', import.meta.url)));
const pune = [4.6, 5.5, 6.2, 6.7, 6.8, 5.2, 4.2, 4.1, 4.9, 5.2, 4.7, 4.3];
const tank = (x, y) => ({ kind: 'box', x, y, w: 1.6, d: 1.6, h: 2, facing: 180 });
const around = [{ kind: 'tree', x: -4, y: -14, w: 4, h: 6 }, { kind: 'box', x: 8, y: -16, w: 12, d: 8, h: 9, facing: 170 }, { kind: 'tree', x: 16, y: 2, w: 5, h: 8 }];
const ROOFS = [
  ['starting roof, 10 x 8 m, 1 tank', { type: 'flat', w: 10, d: 8, facing: 180, tilt: 15 }, [tank(3.4, 2.4)], []],
  ['20 x 15 m, 2 tanks, tree, building', { type: 'flat', w: 20, d: 15, facing: 180, tilt: 15 }, [tank(3.4, 2.4), tank(-6, -3)], around.slice(0, 2)],
  ['30 x 20 m, 2 tanks, 2 trees, building', { type: 'flat', w: 30, d: 20, facing: 180, tilt: 15 }, [tank(3.4, 2.4), tank(-6, -3)], around],
  ['40 x 30 m sloped, 3 tanks, 2 trees, building', { type: 'sloped', w: 40, d: 30, facing: 180, tilt: 10 }, [tank(3.4, 2.4), tank(-6, -3), tank(10, 8)], around],
];

const median = (l) => { const s = [...l].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function time(input) {
  for (let i = 0; i < 5; i++) simulate(input); // let the JIT settle
  const ms = [];
  for (let i = 0; i < runs; i++) { const t = performance.now(); simulate(input); ms.push(performance.now() - t); }
  return median(ms);
}

console.log(`node ${process.version}, ${cpus()[0]?.model ?? 'unknown CPU'}, median of ${runs} calls after 5 warm-up calls\n`);
console.log('| Roof | Panels | JavaScript | WebAssembly | Speed-up | Largest relative difference |');
console.log('|---|---:|---:|---:|---:|---:|');
for (const [name, roof, onRoof, nearby] of ROOFS) {
  const objects = [...onRoof, ...nearby], { panels } = layout(roof, onRoof, 18.5), input = { lat: 18.5, panels, objects, ghi: pune };
  useNative(null); const js = time(input), a = simulate(input);
  if (!useNative(kernel)) throw new Error('shade.wasm was refused');
  const wasm = time(input), b = simulate(input);
  console.log(`| ${name} | ${panels.length} | ${js.toFixed(1)} ms | ${wasm.toFixed(1)} ms | ${(js / wasm).toFixed(1)}x | ${difference(a, b)} |`);
}
