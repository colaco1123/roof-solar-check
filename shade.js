// Loads shade.wasm, the C++ build of the shading model (native/), and wraps its batch API.
// engine.js packs the roof into flat arrays and decides whether to use this at all.
const ABI = 1;
export const STRIDE = { panel: 14, obstacle: 8, step: 9, sky: 5, out: 13 };

/** source: a URL to fetch, or the module's bytes. Rejects if WebAssembly is unavailable. */
export async function loadShade(source) {
  if (typeof WebAssembly !== 'object') throw new Error('WebAssembly is not available');
  const imports = { env: { hypot: Math.hypot } };
  let instance;
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
    ({ instance } = await WebAssembly.instantiate(source, imports));
  } else {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`shade.wasm answered ${response.status}`);
    instance = WebAssembly.instantiateStreaming && /wasm/.test(response.headers.get('content-type') || '')
      ? (await WebAssembly.instantiateStreaming(response, imports)).instance
      : (await WebAssembly.instantiate(await response.arrayBuffer(), imports)).instance;
  }
  return wrap(instance.exports);
}

function wrap(x) {
  if (x.abi_version() !== ABI) throw new Error(`shade.wasm ABI ${x.abi_version()}, wanted ${ABI}`);
  /** Copies Float64Arrays into the arena; returns their addresses (memory may grow, so views are made after). */
  const place = (arrays) => {
    x.arena_reset();
    const at = arrays.map((a) => {
      const p = x.arena_alloc(Math.max(8, a.byteLength)) >>> 0;
      if (!p) throw new Error('shade.wasm is out of memory');
      return p;
    });
    arrays.forEach((a, i) => new Float64Array(x.memory.buffer, at[i], a.length).set(a));
    return at;
  };
  return {
    /** Runs the model. Arrays use the layouts in native/src/shade.h. Returns 13 numbers per panel. */
    simulate(panels, obstacles, steps, sky) {
      const n = panels.length / STRIDE.panel, nObs = obstacles.length / STRIDE.obstacle;
      const out = new Float64Array(n * STRIDE.out);
      const [pp, po, ps, pk, pout] = place([panels, obstacles, steps, sky, out]);
      const work = x.arena_alloc(x.workspace_bytes(n, nObs)) >>> 0;
      if (!work) throw new Error('shade.wasm is out of memory');
      const code = x.simulate(pp, n, po, nObs, ps, steps.length / STRIDE.step, pk, sky.length / STRIDE.sky, pout, work);
      if (code !== 0) throw new Error(`shade.wasm simulate failed with ${code}`);
      out.set(new Float64Array(x.memory.buffer, pout, out.length));
      return out;
    },
    blockedBy(obstacle, [px, py, pz], [dx, dy, dz], flat) {
      const [po] = place([obstacle]);
      return x.blocked_by(po, px, py, pz, dx, dy, dz, flat) === 1;
    },
    overlap(a, b) {
      const [pa, pb] = place([Float64Array.from(a.flat()), Float64Array.from(b.flat())]);
      return x.convex_overlap(pa, a.length, pb, b.length) === 1;
    },
  };
}
