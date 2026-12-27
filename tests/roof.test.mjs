import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from './vendor/astronomy.js';
import { sunPosition } from '../shared/sun.js';
import { layout, simulate, typicalDay, extraterrestrial, blockedBy, shadow, bestSide, corners, suryaGhar, money, directShare } from '../engine.js';

const D = Math.PI / 180;
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} got ${a}, wanted ${b}`);
const pune = [4.6, 5.5, 6.2, 6.7, 6.8, 5.2, 4.2, 4.1, 4.9, 5.2, 4.7, 4.3]; // made up but plausible, for tests only
const sum = (l) => l.reduce((a, b) => a + b, 0);
const total = (r) => sum(r.map((p) => p.year));
const flat = { type: 'flat', w: 10, d: 8, facing: 180, tilt: 15 };

test('Sun position agrees with astronomy-engine around the world', () => {
  for (const [lat, lon, t] of [[18.5, 73.9, '2026-06-21T05:00Z'], [-33.9, 151.2, '2026-12-27T01:00Z'], [52.5, 13.4, '2026-03-20T15:00Z']]) {
    const date = new Date(t), obs = new A.Observer(lat, lon, 0), eq = A.Equator('Sun', date, obs, true, true), hz = A.Horizon(date, obs, eq.ra, eq.dec, null);
    const s = sunPosition(date, lat, lon);
    near(s.alt / D, hz.altitude, 0.1, t); near(s.az / D, hz.azimuth, 0.2, t);
  }
});

test('sunshine above the atmosphere matches textbook values (Duffie and Beckman table 1.10.1)', () => {
  near(extraterrestrial(0, 75) * 3.6, 37.9, 0.6);  // equator, March, MJ per square metre
  near(extraterrestrial(45, 162) * 3.6, 41.7, 0.8); // 45 north, June
  near(extraterrestrial(45, 344) * 3.6, 10.4, 0.6); // 45 north, December
});

test('a typical day adds back up to the sunshine it was given', () => {
  for (const lat of [18.5, 45, -34]) for (let m = 0; m < 12; m++) {
    const h = 0.55 * extraterrestrial(lat, [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344][m]);
    const steps = typicalDay(lat, m, h);
    near(sum(steps.map((s) => s.diffuse + s.beam * Math.sin(s.alt))), h, h * 0.03, `${lat} month ${m}`);
  }
});

test('one open, flat lying panel makes sunshine x size x ratio', () => {
  const { panels } = layout({ type: 'sloped', w: 2, d: 3.2, facing: 180, tilt: 0 }, [], 18.5);
  const [r] = simulate({ lat: 18.5, panels: panels.slice(0, 1), objects: [], ghi: pune, watts: 1000, ratio: 1 });
  const days = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  near(r.year, sum(pune.map((g, i) => g * days[i])), 40);
});

test('yearly yield is in the range real systems in western India report', () => {
  const { panels } = layout(flat, [], 18.5), r = simulate({ lat: 18.5, panels, objects: [], ghi: pune });
  const perKw = total(r) / (panels.length * 0.54);
  assert.ok(perKw > 1350 && perKw < 1700, `${perKw} kWh per kW`);
});

test('facing the equator beats facing away, in both hemispheres', () => {
  const make = (lat, facing) => { const { panels } = layout({ type: 'sloped', w: 6, d: 5, facing, tilt: 30 }, [], lat); return total(simulate({ lat, panels, objects: [], ghi: Array(12).fill(4.5) })); };
  assert.ok(make(40, 180) > make(40, 0) * 1.2);
  assert.ok(make(-40, 0) > make(-40, 180) * 1.2);
});

test('panels stay on the roof, apart from each other and clear of obstacles', () => {
  const tank = { kind: 'box', x: 2, y: 1, w: 1.5, d: 1.5, h: 2, facing: 180 };
  const open = layout(flat, [], 18.5).panels, { panels } = layout(flat, [tank], 18.5);
  assert.ok(panels.length < open.length && panels.length > 4);
  for (const p of open) for (const [x, y] of p.outline) assert.ok(Math.abs(x) <= 5 && Math.abs(y) <= 4);
  for (const p of panels) assert.ok(!(Math.abs(p.x - 2) < 0.75 && Math.abs(p.y - 1) < 0.75));
  for (const p of open) for (const q of open) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 1.1);
});

test('a flat roof uses the side nearest the equator', () => {
  assert.equal(bestSide(90, 18), 180); assert.equal(bestSide(200, 18), 200); assert.equal(bestSide(200, -30), 20);
  assert.ok(corners({ w: 2, d: 4, facing: 90 }).some(([x, y]) => Math.abs(x - 2) < 1e-9 && Math.abs(y - 1) < 1e-9));
});

test('a ray is blocked only below the top of an object and only toward it', () => {
  const wall = { kind: 'box', x: 0, y: -5, w: 10, d: 1, h: 3, facing: 180 }, tree = { kind: 'tree', x: 0, y: -5, w: 1, h: 3 };
  const south = (alt) => [0, -Math.cos(alt * D), Math.sin(alt * D)];
  for (const o of [wall, tree]) {
    assert.equal(blockedBy(o, [0, 0, 0], south(20)), true);
    assert.equal(blockedBy(o, [0, 0, 0], south(45)), false);
    assert.equal(blockedBy(o, [0, 0, 0], [0, Math.cos(0.3), Math.sin(0.3)]), false);
  }
  assert.equal(blockedBy(tree, [3, 0, 0], south(20)), false);
});

test('shadows fall away from the Sun with the right length', () => {
  const s = shadow({ kind: 'box', x: 0, y: 0, w: 1, d: 1, h: 2, facing: 180 }, { alt: 45 * D, az: Math.PI });
  near(Math.max(...s.map((p) => p[1])), 2.5, 1e-9); near(Math.min(...s.map((p) => p[1])), -0.5, 1e-9);
  assert.equal(shadow({ kind: 'box', x: 0, y: 0, w: 1, d: 1, h: 2 }, { alt: -0.1, az: 0 }), null);
});

test('a tall building on the sunny side costs far more than the same one behind', () => {
  const { panels } = layout(flat, [], 18.5), run = (objects) => total(simulate({ lat: 18.5, panels, objects, ghi: pune }));
  const open = run([]), tower = { kind: 'box', x: 0, w: 14, d: 8, h: 10, facing: 180 };
  const south = run([{ ...tower, y: -10 }]), north = run([{ ...tower, y: 10 }]);
  assert.ok(south < open * 0.8, `south ${south / open}`); assert.ok(north > south && north < open);
});

test('row spacing keeps rows clear at noon on the shortest day', () => {
  const { panels } = layout({ ...flat, d: 14, tilt: 20 }, [], 18.5), alt = (90 - 18.5 - 23.45) * D, dir = [0, -Math.cos(alt), Math.sin(alt)];
  assert.ok(new Set(panels.map((p) => p.y.toFixed(2))).size > 1);
  for (const p of panels) assert.equal(directShare(p, panels.filter((q) => q !== p), [], dir), 1);
});

test('money', () => {
  assert.equal(suryaGhar(1), 30000); assert.equal(suryaGhar(3), 78000); assert.equal(suryaGhar(8), 78000);
  const m = money({ yearly: 4000, use: 3000, tariff: 8, exportRate: 3, cost: 165000, subsidy: 78000 });
  assert.equal(m.net, 87000); assert.equal(m.firstYear, 27000); near(m.payback, 3.24, 0.1);
  assert.equal(money({ yearly: 100, use: 3000, tariff: 1, exportRate: 0, cost: 1e6, subsidy: 0 }).payback, null);
});
