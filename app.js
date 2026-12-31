import { $, $$, h, s, hint, store, chosen, choose } from './shared/ui.js';
import { placePicker, zonedToDate } from './shared/places.js';
import { sunPosition } from './shared/sun.js';
import { layout, simulate, shadow, footprint, corners, roughSunshine, suryaGhar, money, MONTHS, useNative, nativeActive } from './engine.js';

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const START = {
  place: null, roof: { type: 'flat', w: 10, d: 8, facing: 180, tilt: 15 },
  things: [{ kind: 'box', label: 'Water tank', x: 3.4, y: 2.4, w: 1.6, d: 1.6, h: 2, facing: 180 }],
  count: null, use: 300, tariff: null, exportRate: null, costPerKw: null, subsidy: null, watts: 540,
};
const saved = store('roof');
const state = { ...START, ...(saved && saved.roof && Array.isArray(saved.things) ? saved : {}) };
const save = () => store('roof', state);

let ghi = null, plan = null, yields = null, selected = -1;
const now = new Date(), view = { day: Math.floor((now - new Date(now.getFullYear(), 0, 1)) / 86400000) % 365, hour: 9 };
const lat = () => state.place?.lat ?? 18.5, lon = () => state.place?.lon ?? 73.9;
const india = () => /India$/.test(state.place?.label || '') || state.place?.tz === 'Asia/Kolkata';
const fmt = (n, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d });
const cash = (n) => (india() ? '₹' : '') + fmt(Math.round(n));

// ---- sunshine ----------------------------------------------------------------
async function sunshine(p) {
  const la = Math.round(p.lat * 2) / 2, lo = Math.round(p.lon * 2) / 2, key = `ghi ${la} ${lo}`, had = store(key);
  if (had?.length === 12) return had;
  const r = await fetch(`https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&longitude=${lo}&latitude=${la}&format=JSON`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('NASA POWER answered ' + r.status);
  const v = (await r.json()).properties.parameter.ALLSKY_SFC_SW_DWN, list = MONTHS.map((m) => v[m.toUpperCase()]);
  if (!list.every((x) => x >= 0 && x < 12)) throw new Error('unexpected sunshine values');
  store(key, list);
  return list;
}
let asked = 0;
async function setPlace(p) {
  if (!p) return;
  const changed = !state.place || state.place.label !== p.label, turn = ++asked;
  state.place = p;
  if (changed || state.tariff == null) {
    Object.assign(state, india() ? { tariff: 8, exportRate: 3, costPerKw: 55000, subsidy: null } : { tariff: null, exportRate: null, costPerKw: null, subsidy: 0 });
    fillInputs();
  }
  $('#sun-source').textContent = 'Getting the average sunshine from NASA...';
  try {
    const got = await sunshine(p);
    if (turn !== asked) return;
    ghi = got;
    $('#sun-source').textContent = `Average sunshine here: ${fmt(ghi.reduce((a, b) => a + b) / 12, 1)} kWh per square metre a day (NASA POWER).`;
  } catch (e) {
    console.warn(e);
    if (turn !== asked) return;
    ghi = roughSunshine(p.lat);
    $('#sun-source').textContent = 'NASA could not be reached, so this uses a rough guess from your latitude. It could be 20% off. Reload later for real data.';
  }
  refresh();
}

// ---- working it out ------------------------------------------------------------
// The shading model runs as WebAssembly (shade.wasm, built from native/) when it loads,
// and in JavaScript otherwise. Add ?engine=js to the address to force JavaScript.
if (!/[?&]engine=js\b/.test(location.search)) {
  import('./shade.js')
    .then(({ loadShade }) => loadShade(new URL('./shade.wasm', import.meta.url)))
    .then((k) => { if (useNative(k) && ghi) refresh(); })
    .catch((e) => console.warn('Shading runs in JavaScript:', e.message));
}
let timer, took = Infinity;
// While something is dragged, keep the numbers live if the model is quick enough.
const live = () => nativeActive() && ghi && took < 50;
function refresh(slow = true) {
  plan = layout(state.roof, state.things.filter((t) => t.h > 0), lat());
  yields = null;
  clearTimeout(timer);
  save();
  if (!slow && live()) return work();
  drawPlan();
  if (slow) timer = setTimeout(work, 120);
}
function work() {
  const start = performance.now();
  if (ghi && plan.panels.length) {
    yields = simulate({ lat: lat(), panels: plan.panels, objects: state.things.filter((t) => t.h > 0), ghi, watts: state.watts || 540 });
    took = performance.now() - start;
  }
  drawPlan(); answer();
}
/** The best panels first, so asking for fewer drops the shaded ones. */
const order = () => yields.map((_, i) => i).sort((a, b) => yields[b].year - yields[a].year);

function answer() {
  const ready = !!yields;
  $('#energy').hidden = $('#cash').hidden = $('#stats').hidden = !ready;
  if (!plan.panels.length) { $('#verdict').textContent = 'No room for a panel'; $('#why').textContent = 'Make the roof larger, or move things off it.'; return; }
  if (!ready) return;
  const best = order(), fit = best.length;
  const enough = Math.max(1, Math.min(fit, Math.ceil((state.use * 12) / Math.max(1, yields[best[0]].year))));
  const count = Math.max(1, Math.min(fit, state.count ?? enough));
  const used = best.slice(0, count).map((i) => yields[i]), months = MONTHS.map((_, m) => used.reduce((t, y) => t + y.months[m], 0));
  const year = used.reduce((t, y) => t + y.year, 0), lost = 1 - year / used.reduce((t, y) => t + y.open, 0), kw = (count * state.watts) / 1000;

  $('#verdict').textContent = lost < 0.1 ? 'Yes, your roof gets good sun' : lost < 0.25 ? 'Yes, but shade takes a bite' : 'Shade is a real problem here';
  $('#why').textContent = `${count} of the ${fit} panel${fit > 1 ? 's' : ''} that fit would make about ${fmt(year)} units a year. `
    + (lost < 0.03 ? 'Shade costs almost nothing.' : `Shade takes ${Math.round(lost * 100)}% of what they could make.`)
    + (lost >= 0.1 && count === fit && fit > 2 ? ' Try fewer panels to drop the shaded ones.' : '');
  stats($('#stats'), [['System size', `${fmt(kw, 1)} kW`], ['Each month', `${fmt(year / 12)} units`], ['Lost to shade', `${Math.round(lost * 100)}%`]]);
  drawBars(months);

  const range = $('#count'); range.max = fit; range.value = count;
  $('#count-out').textContent = `${count} panel${count > 1 ? 's' : ''}, ${fmt(kw, 1)} kW` + (state.count == null ? ', enough for what you use or all that fit' : '');
  const auto = india() ? suryaGhar(kw) : 0;
  $('#subsidy').placeholder = auto; if (document.activeElement !== $('#subsidy')) $('#subsidy').value = state.subsidy ?? auto;
  $('#cash-note').textContent = india()
    ? 'Prices are starting points, so change them to match your bill and your quote. The subsidy is PM Surya Ghar for homes: ₹30,000 per kW for the first 2 kW and ₹18,000 for the third. Check the current amount on the official portal.'
    : 'Enter prices in your own currency. Your bill has the first two and an installer quote has the cost.';
  if (state.tariff > 0 && state.costPerKw > 0) {
    const m = money({ yearly: year, use: state.use * 12, tariff: state.tariff, exportRate: state.exportRate || 0, cost: state.costPerKw * kw, subsidy: state.subsidy ?? auto });
    stats($('#money'), [['You pay', cash(m.net)], ['Saved in year one', cash(m.firstYear)], ['Pays back in', m.payback === null ? 'Over 25 years' : `${fmt(m.payback, 1)} years`], ['Ahead after 25 years', cash(m.gain)]]);
  } else $('#money').replaceChildren(h('div', {}, h('dt', {}, 'Fill in the unit price and the cost to see the payback.')));
  drawPlan(new Set(best.slice(0, count)));
}
const stats = (box, rows) => box.replaceChildren(...rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));

// ---- plan ----------------------------------------------------------------------
let active = null, scale = 1;
const pts = (list) => list.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join(' ');
const STEPS = [[0.95, '--r4', '95% or more'], [0.85, '--r3', '85 to 95%'], [0.7, '--r2', '70 to 85%'], [0, '--r1', 'Under 70%']];

function reach() {
  let r = Math.max(state.roof.w, state.roof.d) * 0.75;
  for (const t of state.things) r = Math.max(r, Math.min(45, Math.abs(t.x) + t.w / 2 + 1), Math.min(45, Math.abs(t.y) + (t.d ?? t.w) / 2 + 1));
  return r + 1;
}
let frozen = null; // keep the scale steady while something is being dragged
function sunNow() {
  const base = new Date(Date.UTC(new Date().getFullYear(), 0, 1 + view.day)).toISOString().slice(0, 10);
  const hh = String(Math.floor(view.hour)).padStart(2, '0'), mm = String(Math.round((view.hour % 1) * 60)).padStart(2, '0');
  return sunPosition(zonedToDate(`${base}T${hh}:${mm}`, state.place?.tz || 'Asia/Kolkata'), lat(), lon());
}
function drawPlan(use = active) {
  active = use;
  const svg = $('#plan'), R = frozen ?? reach(), sun = sunNow();
  scale = R;
  svg.setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`); svg.style.setProperty('--t', `${R * 0.062}px`);
  const kids = [s('polygon', { class: 'roof', points: pts(corners(state.roof)) })];
  plan.panels.forEach((p, i) => {
    const share = yields ? yields[i].year / yields[i].open : null, on = !use || use.has(i);
    const node = s('polygon', { class: 'panel', points: pts(p.outline), fill: share === null ? 'var(--s2)' : on ? `var(${STEPS.find(([min]) => share >= min)[1]})` : 'none', style: on ? '' : 'stroke:var(--muted);stroke-dasharray:.15' });
    kids.push(share === null ? node : hint(node, `Panel makes ${fmt(yields[i].year)} units a year, ${Math.round(share * 100)}% of what it would without shade${on ? '' : ', not installed'}`));
  });
  for (const t of state.things) { const sh = shadow(t, sun); if (sh) kids.push(s('polygon', { class: 'shade', points: pts(sh) })); }
  state.things.forEach((t, i) => {
    kids.push(s('polygon', { class: 'thing' + (i === selected ? ' on' : ''), points: pts(footprint(t)), 'data-i': i }));
    kids.push(s('text', { x: t.x, y: -t.y, 'text-anchor': 'middle', 'dominant-baseline': 'middle', style: 'pointer-events:none;fill:var(--ink)' }, `${t.h} m`));
  });
  kids.push(s('text', { x: 0, y: -R * 0.91, 'text-anchor': 'middle', style: 'font-weight:700;fill:var(--ink)' }, 'N'));
  if (sun.alt > 0) kids.push(s('circle', { cx: Math.sin(sun.az) * R * 0.93, cy: -Math.cos(sun.az) * R * 0.93, r: R * 0.035, fill: 'var(--s2)' }));
  svg.replaceChildren(...kids);
  $('#legend').replaceChildren(...(yields ? ['Sun each panel keeps over a year:', ...STEPS.map(([, c, t]) => h('span', {}, h('i', { style: `background:var(${c})` }), t))] : []), h('span', {}, h('i', { style: 'background:var(--s2);border-radius:50%' }), 'Where the Sun is'));
  $('#day-out').textContent = new Date(2025, 0, 1 + view.day).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  $('#hour-out').textContent = new Date(2025, 0, 1, Math.floor(view.hour), (view.hour % 1) * 60).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (sun.alt <= 0 ? ', the Sun is down' : `, Sun ${Math.round((sun.alt * 180) / Math.PI)}° up`);
}

let drag = null;
$('#plan').addEventListener('pointerdown', (e) => {
  const i = e.target.dataset?.i;
  if (i == null) return;
  selected = +i; frozen = scale;
  const t = state.things[selected]; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: t.x, oy: t.y };
  $('#plan').setPointerCapture(e.pointerId); e.preventDefault(); refresh(false);
});
$('#plan').addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const k = (2 * scale) / $('#plan').getBoundingClientRect().width, t = state.things[selected];
  t.x = Math.round((drag.ox + (e.clientX - drag.x) * k) * 10) / 10; t.y = Math.round((drag.oy - (e.clientY - drag.y) * k) * 10) / 10;
  refresh(false);
});
for (const n of ['pointerup', 'pointercancel']) $('#plan').addEventListener(n, () => { if (!drag) return; drag = null; frozen = null; listThings(); refresh(); });

// ---- bars ------------------------------------------------------------------------
function drawBars(months) {
  const W = 560, H = 210, top = 22, base = 180, max = Math.max(...months, 1), step = W / 12;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Units made in each month' }, s('line', { class: 'grid-line', x1: 0, x2: W, y1: base, y2: base }));
  const hi = months.indexOf(Math.max(...months)), lo = months.indexOf(Math.min(...months));
  months.forEach((v, m) => {
    const tall = Math.max(1, ((base - top) * v) / max), x = m * step + 9, w = step - 18, r = Math.min(4, tall), y = base - tall;
    svg.append(s('path', { class: 'bar', d: `M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}Z` }));
    svg.append(s('text', { x: x + w / 2, y: base + 20, 'text-anchor': 'middle', style: 'font-size:14px' }, MONTHS[m]));
    if (m === hi || m === lo) svg.append(s('text', { x: x + w / 2, y: y - 6, 'text-anchor': 'middle', style: 'font-size:14px;fill:var(--ink)' }, fmt(v)));
    svg.append(hint(s('rect', { x: m * step, y: 0, width: step, height: base, fill: 'transparent' }), `${MONTHS[m]}: ${fmt(v)} units`));
  });
  $('#bars').replaceChildren(svg);
  $('#table').replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Month'), h('th', {}, 'Units (kWh)'))), h('tbody', {}, ...months.map((v, m) => h('tr', {}, h('td', {}, MONTHS[m]), h('td', {}, fmt(v)))))));
}

// ---- inputs ------------------------------------------------------------------------
const side = (a) => COMPASS[Math.round(a / 45) % 8];
function labels() {
  const sloped = state.roof.type === 'sloped';
  $('#facing-label').textContent = sloped ? 'The roof slopes down toward' : 'Front edge faces';
  $('#tilt-label').textContent = sloped ? 'Slope of the roof' : 'Panel tilt';
  $('#facing-out').textContent = `${side(state.roof.facing)} (${state.roof.facing}°)`; $('#tilt-out').textContent = `${state.roof.tilt}°`;
}
function fillInputs() {
  choose('type', state.roof.type);
  for (const k of ['w', 'd', 'facing', 'tilt']) $('#' + k).value = state.roof[k];
  for (const k of ['use', 'tariff', 'exportRate', 'costPerKw', 'watts']) $('#' + k).value = state[k] ?? '';
  labels();
}
for (const k of ['w', 'd', 'facing', 'tilt']) $('#' + k).addEventListener('input', (e) => {
  const v = e.target.valueAsNumber;
  if (!(v >= +e.target.min && v <= +e.target.max)) return; // half typed
  state.roof[k] = v; state.count = null; labels(); refresh();
});
$$('input[name=type]').forEach((n) => n.addEventListener('change', () => { state.roof.type = chosen('type'); state.count = null; labels(); refresh(); }));
for (const k of ['use', 'tariff', 'exportRate', 'costPerKw', 'subsidy']) $('#' + k).addEventListener('input', (e) => {
  state[k] = Number.isFinite(e.target.valueAsNumber) ? Math.max(0, e.target.valueAsNumber) : k === 'use' ? 0 : null; save(); if (yields) answer();
});
$('#watts').addEventListener('input', (e) => { const v = e.target.valueAsNumber; if (v >= 100 && v <= 800) { state.watts = v; refresh(); } });
$('#count').addEventListener('input', (e) => { state.count = +e.target.value; save(); answer(); });

const NEW = {
  tank: { kind: 'box', label: 'Water tank', w: 1.6, d: 1.6, h: 2 }, tree: { kind: 'tree', label: 'Tree', w: 4, h: 3 },
  building: { kind: 'box', label: 'Building', w: 10, d: 8, h: 4 },
};
$$('[data-add]').forEach((b) => b.addEventListener('click', () => {
  const kind = b.dataset.add, n = NEW[kind], south = lat() >= 0 ? -1 : 1;
  const t = { ...n, x: kind === 'tank' ? 0 : state.things.length % 2 ? 2 : -2, y: kind === 'tank' ? 0 : south * (state.roof.d / 2 + (n.d ?? n.w) / 2 + 2), facing: state.roof.facing };
  state.things.push(t); selected = state.things.length - 1; listThings(); refresh();
  $('#things').lastElementChild.querySelector('input').focus({ preventScroll: true });
}));
function listThings() {
  $('#things').replaceChildren(...state.things.map((t, i) => {
    const num = (key, label, min, max, get = t[key]) => {
      const id = `t${i}${key}`;
      return h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type: 'number', step: 0.1, min, max, value: get, inputmode: 'decimal', onfocus: () => { if (selected !== i) { selected = i; drawPlan(); } }, oninput: (e) => {
        const v = e.target.valueAsNumber; if (v >= min && v <= max) { t[key] = v; refresh(); }
      } }));
    };
    return h('div', { class: 'item' }, h('header', {}, h('h3', {}, t.label), h('button', { type: 'button', class: 'link', onclick: () => { state.things.splice(i, 1); selected = -1; listThings(); refresh(); } }, 'Remove')),
      h('div', { class: 'row' }, num('h', 'Height (m)', 0, 100), num('w', t.kind === 'tree' ? 'Across (m)' : 'Width (m)', 0.2, 100), t.kind !== 'tree' && num('d', 'Depth (m)', 0.2, 100)),
      h('div', { class: 'row' }, num('x', 'East of centre (m)', -100, 100), num('y', 'North of centre (m)', -100, 100)));
  }));
}

$('#day').value = view.day; $('#hour').value = view.hour;
$('#day').addEventListener('input', (e) => { view.day = +e.target.value; drawPlan(); });
$('#hour').addEventListener('input', (e) => { stop(); view.hour = +e.target.value; drawPlan(); });
let playing = null;
function stop() { clearInterval(playing); playing = null; $('#play').textContent = 'Play the day'; }
$('#play').addEventListener('click', () => {
  if (playing) return stop();
  view.hour = 6; $('#play').textContent = 'Stop';
  playing = setInterval(() => { view.hour += 0.25; if (view.hour > 19) { stop(); view.hour = 12; } $('#hour').value = view.hour; drawPlan(); }, 110);
});

const picker = placePicker($('#place'), setPlace);
fillInputs(); listThings(); refresh();
if (state.place) picker.set(state.place);
