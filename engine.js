// Panel layout, shading and energy. x is metres east, y is metres north, z is metres
// above the roof surface (its middle, for a sloped roof). No DOM code in here.
import { altAz } from './shared/sun.js';

const D = Math.PI / 180, PI = Math.PI;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const TYPICAL_DAY = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344]; // Klein 1977
const LONG = 2.28, SHORT = 1.13, EDGE = 0.4, CLEAR = 0.2;                       // a common 540 W module

const declination = (day) => 23.45 * D * Math.sin((2 * PI * (284 + day)) / 365);
const direction = (alt, az) => [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];

// ---- shapes ----------------------------------------------------------------
/** Corners of a w by d rectangle whose front (its d side) points to compass `facing`. */
export function corners({ x = 0, y = 0, w, d, facing = 180 }) {
  const f = facing * D, up = [-Math.sin(f), -Math.cos(f)], right = [up[1], -up[0]];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (a * w * right[0] + b * d * up[0]) / 2, y + (a * w * right[1] + b * d * up[1]) / 2]);
}
export const footprint = (o) => (o.kind === 'tree'
  ? Array.from({ length: 20 }, (_, i) => [o.x + (o.w / 2) * Math.cos(i * PI / 10), o.y + (o.w / 2) * Math.sin(i * PI / 10)])
  : corners(o));
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (q[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (q[0] - out.at(-2)[0]) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
/** Outline of the shadow an object throws on the roof surface, or null at night. */
export function shadow(o, sun) {
  if (sun.alt < 2 * D || o.h <= 0) return null;
  const len = Math.min(200, o.h / Math.tan(sun.alt)), f = footprint(o);
  return hull([...f, ...f.map(([x, y]) => [x - len * Math.sin(sun.az), y - len * Math.cos(sun.az)])]);
}
export function overlap(a, b) { // separating axis test for convex outlines
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i], poly[(i + 1) % poly.length]], n = [q[1] - p[1], p[0] - q[0]];
    const range = (s) => { const v = s.map((c) => c[0] * n[0] + c[1] * n[1]); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = range(a), [b0, b1] = range(b);
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

// ---- layout ----------------------------------------------------------------
/** The side of a flat roof that points most nearly at the equator. */
export function bestSide(facing, lat) {
  const want = lat >= 0 ? 180 : 0, off = (a) => Math.abs((((a - want) % 360) + 540) % 360 - 180);
  return [0, 90, 180, 270].map((t) => (facing + t) % 360).reduce((a, b) => (off(b) < off(a) - 1e-9 ? b : a));
}

/** Fits as many panels as possible. Rows on a flat roof are spaced for the shortest day. */
export function layout(roof, objects, lat) {
  const flat = roof.type !== 'sloped';
  const facing = flat ? bestSide(roof.facing, lat) : roof.facing;
  const turned = flat && Math.round((((facing - roof.facing) % 360) + 360) % 360) % 180 === 90;
  const [W, H] = turned ? [roof.d, roof.w] : [roof.w, roof.d];
  const tilt = roof.tilt * D, blocked = objects.map((o) => ({ ...o, w: o.w + 2 * CLEAR, d: (o.d ?? o.w) + 2 * CLEAR })).map(footprint);
  const up = [-Math.sin(facing * D), -Math.cos(facing * D)], right = [up[1], -up[0]];
  let best = [];
  for (const [w, len] of [[SHORT, LONG], [LONG, SHORT]]) {
    const deep = len * Math.cos(tilt), pitch = deep + (flat ? rowGap(len, tilt, lat, facing) : 0.03);
    const across = Math.floor((W - 2 * EDGE + 0.02) / (w + 0.02)), rows = Math.floor((H - 2 * EDGE + pitch - deep) / pitch);
    if (across < 1 || rows < 1) continue;
    const panels = [];
    const x0 = -(across * (w + 0.02) - 0.02) / 2 + w / 2, y0 = -((rows - 1) * pitch + deep) / 2 + deep / 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < across; c++) {
      const lx = x0 + c * (w + 0.02), ly = y0 + r * pitch;
      const x = lx * right[0] + ly * up[0], y = lx * right[1] + ly * up[1];
      const outline = corners({ x, y, w, d: deep, facing });
      if (blocked.some((b) => overlap(b, outline))) continue;
      const z = flat ? 0.3 + (len / 2) * Math.sin(tilt) : ly * Math.tan(tilt) + 0.1;
      const u = [right[0], right[1], 0], v = [up[0] * Math.cos(tilt), up[1] * Math.cos(tilt), Math.sin(tilt)];
      panels.push({ x, y, z, w, len, outline, u, v, normal: [-up[0] * Math.sin(tilt), -up[1] * Math.sin(tilt), Math.cos(tilt)] });
    }
    if (panels.length > best.length) best = panels;
  }
  return { panels: best, facing, tilt: roof.tilt };
}
function rowGap(len, tilt, lat, facing) {
  // Clear of the next row two hours either side of noon on the shortest day.
  const sun = altAz(lat * D, (lat >= 0 ? -23.45 : 23.45) * D, 30 * D), rise = len * Math.sin(tilt);
  const reach = sun.alt > 3 * D ? (rise * Math.abs(Math.cos(sun.az - facing * D))) / Math.tan(sun.alt) : Infinity;
  return Math.max(tilt > 3 * D ? 0.5 : 0.03, Math.min(reach, rise * 3));
}

// ---- shading ---------------------------------------------------------------
export function blockedBy(o, [px, py, pz], dir) {
  const flat = Math.hypot(dir[0], dir[1]);
  if (flat < 1e-9) return false;
  let enter = 0, leave = Infinity;
  if (o.kind === 'tree') {
    const ox = px - o.x, oy = py - o.y, dx = dir[0] / flat, dy = dir[1] / flat;
    const b = ox * dx + oy * dy, disc = b * b - (ox * ox + oy * oy - (o.w / 2) ** 2);
    if (disc <= 0) return false;
    enter = Math.max(0, -b - Math.sqrt(disc)); leave = -b + Math.sqrt(disc);
  } else {
    const f = (o.facing ?? 180) * D, up = [-Math.sin(f), -Math.cos(f)], right = [up[1], -up[0]];
    for (const [axis, half] of [[right, o.w / 2], [up, o.d / 2]]) {
      const p = (px - o.x) * axis[0] + (py - o.y) * axis[1], v = (dir[0] * axis[0] + dir[1] * axis[1]) / flat;
      if (Math.abs(v) < 1e-9) { if (Math.abs(p) >= half) return false; continue; }
      const a = (-half - p) / v, b = (half - p) / v;
      enter = Math.max(enter, Math.min(a, b)); leave = Math.min(leave, Math.max(a, b));
    }
  }
  return leave > enter && pz + (enter * dir[2]) / flat < o.h;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function behindPanel(q, p, dir) {
  const c = [q.x - p[0], q.y - p[1], q.z - p[2]], k = dot(dir, q.normal);
  if (Math.abs(k) < 1e-6) return false;
  const t = dot(c, q.normal) / k;
  if (t <= 0.02) return false;
  const hit = [dir[0] * t - c[0], dir[1] * t - c[1], dir[2] * t - c[2]];
  return Math.abs(dot(hit, q.u)) < q.w / 2 && Math.abs(dot(hit, q.v)) < q.len / 2;
}
const SPOTS = [[0, 0], [-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]];
const spot = (p, [a, b]) => [0, 1, 2].map((i) => [p.x, p.y, p.z][i] + a * p.w * p.u[i] + b * p.len * p.v[i]);

/** Share of a panel's direct light that still turns into power, 0 to 1. */
export function directShare(panel, neighbours, objects, dir) {
  let shaded = 0;
  for (const at of SPOTS) {
    const p = spot(panel, at);
    if (objects.some((o) => blockedBy(o, p, dir)) || neighbours.some((q) => behindPanel(q, p, dir))) shaded++;
  }
  // Cells are wired in chains, so shade costs about twice its area.
  return Math.max(0, 1 - (2 * shaded) / SPOTS.length);
}
function skyShare(panel, objects) {
  let open = 0, all = 0;
  const p = spot(panel, [0, 0]);
  for (let e = 5; e < 90; e += 10) for (let a = 0; a < 360; a += 15) {
    const dir = direction(e * D, a * D), w = Math.cos(e * D) * Math.max(0, dot(dir, panel.normal));
    all += w; if (!objects.some((o) => blockedBy(o, p, dir))) open += w;
  }
  return all ? open / all : 0;
}

// ---- energy ----------------------------------------------------------------
/** Daily sunshine on a flat surface above the atmosphere, kWh per square metre. */
export function extraterrestrial(lat, day) {
  const dec = declination(day), l = lat * D, ws = sunsetAngle(l, dec);
  return (24 / PI) * 1.361 * (1 + 0.033 * Math.cos((2 * PI * day) / 365)) * (Math.cos(l) * Math.cos(dec) * Math.sin(ws) + ws * Math.sin(l) * Math.sin(dec));
}
const sunsetAngle = (l, dec) => Math.acos(Math.max(-1, Math.min(1, -Math.tan(l) * Math.tan(dec))));
/** A stand-in when no measured sunshine is available: half to 55% gets through. */
export const roughSunshine = (lat) => TYPICAL_DAY.map((d) => 0.52 * extraterrestrial(lat, d));

/** Half hourly direct (normal) and diffuse light for a typical day of a month (Erbs, Collares-Pereira and Rabl). */
export function typicalDay(lat, month, ghi) {
  const day = TYPICAL_DAY[month], dec = declination(day), l = lat * D, ws = sunsetAngle(l, dec), H0 = extraterrestrial(lat, day);
  if (H0 < 0.05 || ghi <= 0) return [];
  const k = Math.min(0.8, Math.max(0.3, ghi / H0));
  const kd = ws <= 81.4 * D ? 1.391 - 3.56 * k + 4.189 * k ** 2 - 2.137 * k ** 3 : 1.311 - 3.022 * k + 3.427 * k ** 2 - 1.821 * k ** 3;
  const a = 0.409 + 0.5016 * Math.sin(ws - PI / 3), b = 0.6609 - 0.4767 * Math.sin(ws - PI / 3), steps = [];
  for (let h = -11.75; h < 12; h += 0.5) {
    const w = h * 15 * D, shape = Math.cos(w) - Math.cos(ws);
    if (Math.abs(w) >= ws || shape <= 0) continue;
    const s = altAz(l, dec, w);
    if (s.alt > 1 * D) steps.push({ ...s, dir: direction(s.alt, s.az), g: shape * (a + b * Math.cos(w)), d: shape });
  }
  const sumG = steps.reduce((t, s) => t + s.g, 0), sumD = steps.reduce((t, s) => t + s.d, 0);
  return steps.map((s) => {
    const g = (ghi * s.g) / sumG, d = Math.min(g, (ghi * kd * s.d) / sumD);
    return { alt: s.alt, az: s.az, dir: s.dir, g, diffuse: d, beam: Math.min((g - d) / Math.sin(s.alt), 0.55) };
  });
}

/**
 * ghi: twelve daily averages, kWh per square metre on the flat. Returns kWh per month.
 * watts: size of one panel. ratio: share left after heat, dirt, wiring and the inverter.
 */
export function simulate(input) {
  if (kernel) {
    try { return simulateNative(kernel, input); } catch (e) { console.warn('Shading falls back to JavaScript:', e); kernel = null; }
  }
  return simulateJS(input);
}

/** The reference model in plain JavaScript. shade.wasm has to agree with it. */
export function simulateJS({ lat, panels, objects, ghi, watts = 540, ratio = 0.78 }) {
  const out = panels.map(() => ({ months: Array(12).fill(0), open: 0 })), days = ghi.map((g, m) => typicalDay(lat, m, g));
  panels.forEach((p, i) => {
    const near = panels.filter((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 9), sky = skyShare(p, objects);
    const dome = (1 + p.normal[2]) / 2, ground = ((1 - p.normal[2]) / 2) * 0.2;
    days.forEach((steps, m) => {
      for (const s of steps) {
        const direct = s.beam * Math.max(0, dot(s.dir, p.normal)), soft = s.diffuse * dome, bounce = s.g * ground;
        const scale = DAYS[m] * (watts / 1000) * ratio;
        out[i].open += (direct + soft + bounce) * scale;
        out[i].months[m] += ((direct > 0 ? direct * directShare(p, near, objects, s.dir) : 0) + soft * sky + bounce) * scale;
      }
    });
  });
  return out.map((o) => ({ ...o, year: o.months.reduce((a, b) => a + b, 0) }));
}

// ---- the WebAssembly build -----------------------------------------------------
// native/ holds a C++ port of simulateJS and the tests it calls. shade.js loads it and
// useNative() switches simulate() over once it agrees with the reference on a test roof.
let kernel = null;
export const TOLERANCE = 1e-9; // largest relative difference in any month accepted from shade.wasm

let skyRays = null;
/** The sky samples skyShare walks through, packed as dir, |dir.xy|, cos(elevation). */
function packSky() {
  if (skyRays) return skyRays;
  const list = [];
  for (let e = 5; e < 90; e += 10) for (let a = 0; a < 360; a += 15) {
    const dir = direction(e * D, a * D);
    list.push(...dir, Math.hypot(dir[0], dir[1]), Math.cos(e * D));
  }
  return (skyRays = Float64Array.from(list));
}
export function packObstacle(o, into = new Float64Array(8), at = 0) {
  const f = (o.facing ?? 180) * D;
  into.set([o.kind === 'tree' ? 1 : 0, o.x, o.y, o.w, o.kind === 'tree' ? 0 : (o.d ?? NaN), o.h, Math.sin(f), Math.cos(f)], at);
  return into;
}
/** Flat arrays in the layouts native/src/shade.h describes. */
export function packRoof({ lat, panels, objects, ghi, watts = 540, ratio = 0.78 }) {
  const p = new Float64Array(panels.length * 14), o = new Float64Array(objects.length * 8), steps = [];
  panels.forEach((q, i) => p.set([q.x, q.y, q.z, q.w, q.len, ...q.u, ...q.v, ...q.normal], i * 14));
  objects.forEach((q, i) => packObstacle(q, o, i * 8));
  ghi.forEach((g, m) => {
    const scale = DAYS[m] * (watts / 1000) * ratio;
    for (const s of typicalDay(lat, m, g)) steps.push(m, ...s.dir, Math.hypot(s.dir[0], s.dir[1]), s.beam, s.diffuse, s.g, scale);
  });
  return { panels: p, obstacles: o, steps: Float64Array.from(steps), sky: packSky() };
}
function simulateNative(k, input) {
  const r = packRoof(input), out = k.simulate(r.panels, r.obstacles, r.steps, r.sky);
  return input.panels.map((_, i) => {
    const months = Array.from(out.subarray(i * 13, i * 13 + 12));
    return { months, open: out[i * 13 + 12], year: months.reduce((a, b) => a + b, 0) };
  });
}
/** Largest relative difference between two simulate() results, months and totals. */
export function difference(a, b) {
  let worst = a.length === b.length ? 0 : Infinity;
  const rel = (x, y) => (x === y ? 0 : Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y)));
  a.forEach((p, i) => { for (let m = 0; m < 12; m++) worst = Math.max(worst, rel(p.months[m], b[i]?.months[m])); worst = Math.max(worst, rel(p.open, b[i]?.open)); });
  return Number.isNaN(worst) ? Infinity : worst;
}

/** Hands simulate() a kernel from shade.js, after checking it on a small shaded roof. Pass null to go back. */
export function useNative(k) {
  kernel = null;
  if (!k) return false;
  try {
    const objects = [{ kind: 'box', x: 1, y: -2.5, w: 1.5, d: 1, h: 2, facing: 160 }, { kind: 'tree', x: -2, y: -4, w: 2, h: 4 }];
    const input = { lat: 18.5, panels: layout({ type: 'sloped', w: 5, d: 3, facing: 180, tilt: 20 }, [], 18.5).panels, objects, ghi: Array(12).fill(5) };
    if (difference(simulateNative(k, input), simulateJS(input)) > TOLERANCE) throw new Error('shade.wasm disagrees with the JavaScript model');
    kernel = k;
  } catch (e) { console.warn('Shading stays in JavaScript:', e); }
  return kernel !== null;
}
export const nativeActive = () => kernel !== null;

// ---- money -----------------------------------------------------------------
/** PM Surya Ghar support for homes: 30,000 per kW for the first 2 kW, 18,000 for the third. */
export const suryaGhar = (kw) => Math.round(30000 * Math.min(2, kw) + 18000 * Math.max(0, Math.min(1, kw - 2)));

export function money({ yearly, use, tariff, exportRate, cost, subsidy }) {
  const net = Math.max(0, cost - subsidy), year = (made) => Math.min(made, use) * tariff + Math.max(0, made - use) * exportRate;
  let left = net, payback = null, total = 0;
  for (let y = 0; y < 25; y++) {
    const s = year(yearly * 0.995 ** y); // panels fade about half a percent a year
    if (payback === null && s > 0 && left <= s) payback = y + left / s;
    left -= s; total += s;
  }
  return { net, firstYear: year(yearly), payback, gain: total - net };
}
