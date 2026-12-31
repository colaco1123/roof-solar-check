// WebAssembly entry points. Built freestanding (no libc): memory comes from a bump arena
// above __heap_base that the page resets before each batch, and the only import is
// Math.hypot. See shade.js for the JavaScript side.
#include "geometry.h"
#include "shade.h"

#define EXPORT(name) extern "C" __attribute__((export_name(name)))

extern "C" unsigned char __heap_base;

namespace {
constexpr unsigned long kPage = 65536;
unsigned long arena_top = 0;
}  // namespace

EXPORT("abi_version") int abi_version() { return 1; }

/** Forgets every earlier allocation. */
EXPORT("arena_reset") void arena_reset() { arena_top = reinterpret_cast<unsigned long>(&__heap_base); }

/** Returns a 16 byte aligned block of `bytes`, growing memory as needed, or 0 on failure. */
EXPORT("arena_alloc") void* arena_alloc(unsigned long bytes) {
  if (arena_top == 0) arena_reset();
  const unsigned long start = (arena_top + 15) & ~15ul, end = start + bytes;
  if (end < start) return nullptr;
  const unsigned long have = __builtin_wasm_memory_size(0) * kPage;
  if (end > have) {
    const unsigned long pages = (end - have + kPage - 1) / kPage;
    if (__builtin_wasm_memory_grow(0, pages) == static_cast<unsigned long>(-1)) return nullptr;
  }
  arena_top = end;
  return reinterpret_cast<void*>(start);
}

EXPORT("workspace_bytes") unsigned long workspace_bytes(int n_panels, int n_obstacles) {
  return shade::workspace_bytes(n_panels, n_obstacles);
}

/** Runs the whole model. Returns 0 or a negative error code. */
EXPORT("simulate") int simulate(const double* panels, int n_panels, const double* obstacles, int n_obstacles,
                                const double* steps, int n_steps, const double* sky, int n_sky, double* out,
                                void* workspace) {
  const shade::Input in{panels, n_panels, obstacles, n_obstacles, steps, n_steps, sky, n_sky};
  return shade::simulate(in, out, workspace);
}

/** Single ray test against one packed obstacle, for parity tests. */
EXPORT("blocked_by") int blocked_by(const double* obstacle, double px, double py, double pz, double dx, double dy,
                                    double dz, double flat) {
  return shade::blocked_by(shade::make_obstacle(obstacle), px, py, pz, shade::Ray{dx, dy, dz, flat}) ? 1 : 0;
}

/** Convex outline overlap, for parity tests. Outlines are x, y pairs. */
EXPORT("convex_overlap") int convex_overlap(const double* a, int na, const double* b, int nb) {
  return shade::convex_overlap(a, na, b, nb) ? 1 : 0;
}
