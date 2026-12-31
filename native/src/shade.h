// Batch shading and energy model for roof-solar-check. Flat array layouts (all doubles):
//   panels    14 per panel:    x, y, z, w, len, u[3], v[3], normal[3]
//   obstacles  8 per obstacle: kind (0 box, 1 tree), x, y, w, d, h, sin(facing), cos(facing)
//   steps      9 per sun step: month, dir[3], |dir.xy|, beam, diffuse, global, scale
//              (steps must be grouped by month in ascending order, as engine.js builds them)
//   sky        5 per sample:   dir[3], |dir.xy|, cos(elevation)
//   out       13 per panel:    kWh for each of 12 months, then kWh with no shade at all
#pragma once

#include <stddef.h>

namespace shade {

constexpr int kPanelStride = 14;
constexpr int kObstacleStride = 8;
constexpr int kStepStride = 9;
constexpr int kSkyStride = 5;
constexpr int kOutStride = 13;
constexpr double kNeighbourReach = 9.0;  // metres; panels further apart never shade each other

struct Input {
  const double* panels; int n_panels;
  const double* obstacles; int n_obstacles;
  const double* steps; int n_steps;
  const double* sky; int n_sky;
};

/** Bytes of scratch memory simulate() needs for this input. */
size_t workspace_bytes(int n_panels, int n_obstacles);

/** Fills out[n_panels * 13]. Returns 0, or a negative code for bad input. */
int simulate(const Input& in, double* out, void* workspace);

}  // namespace shade

// Distance in plan used to pick neighbouring panels. The WebAssembly build imports
// Math.hypot from the page so the 9 m cut-off matches engine.js to the last bit.
#if defined(__wasm__)
extern "C" __attribute__((import_module("env"), import_name("hypot"))) double shade_hypot(double x, double y);
#else
extern "C" double shade_hypot(double x, double y);
#endif
