// Parity between shade.wasm (native/) and the JavaScript model in engine.js.
// SHADE_WASM=path picks another build, as CI does after rebuilding it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { layout, simulate, simulateJS, useNative, nativeActive, difference, TOLERANCE, blockedBy, overlap, packObstacle, corners, footprint, roughSunshine } from '../engine.js';
import { loadShade } from '../shade.js';

const D = Math.PI / 180;
const wasmPath = process.env.SHADE_WASM || fileURLToPath(new URL('../shade.wasm', import.meta.url));
const kernel = await loadShade(readFileSync(wasmPath));
const pune = [4.6, 5.5, 6.2, 6.7, 6.8, 5.2, 4.2, 4.1, 4.9, 5.2, 4.7, 4.3];
const flat = { type: 'flat', w: 10, d: 8, facing: 180, tilt: 15 };
const tank = (x, y, h = 2) => ({ kind: 'box', x, y, w: 1.6, d: 1.6, h, facing: 180 });

// Each scenario: [name, roof, objects used for the layout, objects used for shading, lat, ghi, extra]
const tower = { kind: 'box', x: 0, w: 14, d: 8, h: 10, facing: 180 };
const SCENES = [
  ['open flat roof (roof.test.mjs)', flat, [], [], 18.5, pune],
  ['tank on a flat roof (roof.test.mjs)', flat, [{ ...tank(2, 1), w: 1.5, d: 1.5 }], [{ ...tank(2, 1), w: 1.5, d: 1.5 }], 18.5, pune],
  ['tower to the south (roof.test.mjs)', flat, [], [{ ...tower, y: -10 }], 18.5, pune],
  ['tower to the north (roof.test.mjs)', flat, [], [{ ...tower, y: 10 }], 18.5, pune],
  ['one flat lying panel (roof.test.mjs)', { type: 'sloped', w: 2, d: 3.2, facing: 180, tilt: 0 }, [], [], 18.5, pune, { watts: 1000, ratio: 1 }],
  ['sloped roof facing away, 40 N (roof.test.mjs)', { type: 'sloped', w: 6, d: 5, facing: 0, tilt: 30 }, [], [], 40, Array(12).fill(4.5)],
  ['sloped roof facing north, 40 S (roof.test.mjs)', { type: 'sloped', w: 6, d: 5, facing: 0, tilt: 30 }, [], [], -40, Array(12).fill(4.5)],
  ['deep roof with close rows (roof.test.mjs)', { ...flat, d: 14, tilt: 20 }, [], [], 18.5, pune],
  ['the page\'s starting roof', flat, [tank(3.4, 2.4)], [tank(3.4, 2.4)], 18.5, pune],
  ['large flat roof, tanks, tree and a turned building', { type: 'flat', w: 30, d: 20, facing: 180, tilt: 15 },
    [tank(3.4, 2.4), tank(-6, -3)], [tank(3.4, 2.4), tank(-6, -3), { kind: 'tree', x: -4, y: -14, w: 4, h: 6 }, { kind: 'box', x: 8, y: -16, w: 12, d: 8, h: 9, facing: 170 }], 18.5, pune],
  ['east sloped roof, Berlin, rough sunshine', { type: 'sloped', w: 12, d: 7, facing: 100, tilt: 35 }, [],
    [{ kind: 'tree', x: 9, y: 2, w: 5, h: 12 }, { kind: 'box', x: -3, y: 8, w: 6, d: 3, h: 6, facing: 135 }], 52.5, roughSunshine(52.5)],
  ['southern roof facing 20 degrees, Sydney', { type: 'flat', w: 14, d: 9, facing: 200, tilt: 10 }, [{ kind: 'tree', x: 1, y: -1, w: 1.2, h: 3 }],
    [{ kind: 'tree', x: 1, y: -1, w: 1.2, h: 3 }, { kind: 'box', x: 0, y: 12, w: 20, d: 4, h: 7, facing: 20 }], -33.9, roughSunshine(-33.9)],
  ['far north, dark winter months', { type: 'sloped', w: 8, d: 6, facing: 180, tilt: 45 }, [], [tank(0, -6, 3)], 64, roughSunshine(64)],
  ['equator, no tilt, building all round', { type: 'flat', w: 9, d: 9, facing: 180, tilt: 0 }, [],
    [0, 90, 180, 270].map((f) => ({ kind: 'box', x: 7 * Math.sin(f * D), y: 7 * Math.cos(f * D), w: 9, d: 1, h: 3, facing: f })), 0, pune],
];

let worst = 0;
for (const [name, roof, blocking, objects, lat, ghi, extra = {}] of SCENES) {
  test(`shade.wasm matches the JavaScript model: ${name}`, () => {
    const { panels } = layout(roof, blocking, lat);
    assert.ok(panels.length > 0);
    const input = { lat, panels, objects, ghi, ...extra };
    useNative(null);
    const js = simulate(input);
    assert.ok(useNative(kernel));
    const wasm = simulate(input);
    useNative(null);
    assert.equal(wasm.length, js.length);
    const diff = difference(wasm, js);
    worst = Math.max(worst, diff);
    assert.ok(diff <= TOLERANCE, `relative difference ${diff}`);
    for (let i = 0; i < js.length; i++) assert.ok(Math.abs(wasm[i].year - js[i].year) <= TOLERANCE * js[i].year);
  });
}
test.after(() => console.log(`largest relative difference over ${SCENES.length} roofs: ${worst}`));

test('ray tests agree on random obstacles, points and directions', () => {
  let seed = 7;
  const r = (lo, hi) => { seed = (seed * 16807) % 2147483647; return lo + ((hi - lo) * seed) / 2147483647; };
  let hits = 0;
  for (let i = 0; i < 20000; i++) {
    const o = { kind: i % 3 ? 'box' : 'tree', x: r(-6, 6), y: r(-6, 6), w: r(0.3, 8), d: r(0.3, 8), h: r(0.2, 10), facing: r(0, 360) };
    const alt = r(0, 89) * D, az = r(0, 360) * D, dir = [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
    const p = [r(-6, 6), r(-6, 6), r(0, 2)], want = blockedBy(o, p, dir);
    hits += want;
    assert.equal(kernel.blockedBy(packObstacle(o), p, dir, Math.hypot(dir[0], dir[1])), want, JSON.stringify({ o, p, dir }));
  }
  assert.ok(hits > 2000 && hits < 18000, `${hits} hits`);
});

test('convex overlap agrees on random outlines', () => {
  let seed = 11, both = 0;
  const r = (lo, hi) => { seed = (seed * 16807) % 2147483647; return lo + ((hi - lo) * seed) / 2147483647; };
  const shape = () => (r(0, 1) < 0.3
    ? footprint({ kind: 'tree', x: r(-3, 3), y: r(-3, 3), w: r(0.5, 4) })
    : corners({ x: r(-3, 3), y: r(-3, 3), w: r(0.5, 4), d: r(0.5, 4), facing: r(0, 360) }));
  for (let i = 0; i < 5000; i++) {
    const a = shape(), b = shape(), want = overlap(a, b);
    both += want;
    assert.equal(kernel.overlap(a, b), want);
  }
  // Edge to edge counts as apart in both.
  const square = [[0, 0], [2, 0], [2, 2], [0, 2]], next = [[2, 0], [4, 0], [4, 2], [2, 2]];
  assert.equal(overlap(square, next), false);
  assert.equal(kernel.overlap(square, next), false);
  assert.ok(both > 500 && both < 4500);
});

test('simulate() falls back to JavaScript when shade.wasm is missing or wrong', async () => {
  const { panels } = layout(flat, [], 18.5), input = { lat: 18.5, panels, objects: [tank(0, -5)], ghi: pune };
  useNative(null);
  assert.equal(nativeActive(), false);
  assert.equal(difference(simulate(input), simulateJS(input)), 0);

  const warn = console.warn; console.warn = () => {};
  try {
    const lying = { simulate: (...a) => kernel.simulate(...a).map((v) => v * 1.01) };
    assert.equal(useNative(lying), false, 'a kernel that disagrees is refused');
    assert.equal(nativeActive(), false);

    let calls = 0;
    const breaking = { simulate: (...a) => { if (calls++) throw new Error('lost memory'); return kernel.simulate(...a); } };
    assert.equal(useNative(breaking), true);
    assert.equal(difference(simulate(input), simulateJS(input)), 0, 'a failing call still gives the JavaScript answer');
    assert.equal(nativeActive(), false, 'and switches back to JavaScript');
  } finally { console.warn = warn; }

  await assert.rejects(loadShade(new Uint8Array([0, 97, 115, 109, 9, 9, 9, 9])));
});
