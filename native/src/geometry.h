// Geometric tests used by the shading model. Each one mirrors a function in engine.js
// operation for operation, so the WebAssembly build gives the same answers as the
// JavaScript reference. Coordinates: x metres east, y metres north, z metres up.
#pragma once

namespace shade {

constexpr double kInf = __builtin_inf();

inline double max2(double a, double b) { return a > b ? a : b; }
inline double min2(double a, double b) { return a < b ? a : b; }
inline double absd(double a) { return __builtin_fabs(a); }
inline double sqrtd(double a) { return __builtin_sqrt(a); }
inline double dot3(const double* a, const double* b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
inline bool is_nan(double a) { return a != a; }

/** A sun or sky direction: unit vector plus the length of its horizontal part. */
struct Ray {
  double x, y, z, flat;
};

enum Kind { kBox = 0, kTree = 1 };

/** An obstacle with its frame precomputed. Boxes are oriented by `facing`, trees are
 * vertical cylinders (engine.js treats their crowns as solid columns). */
struct Obstacle {
  int kind;
  bool valid;          // false when a size is NaN; the JS test can never block then
  double x, y, h;
  double hw, hd;       // half width (along `right`) and half depth (along `up`)
  double r2;           // squared radius, trees only
  double ux, uy;       // up    = (-sin f, -cos f)
  double rx, ry;       // right = (up.y, -up.x)
};

/** Builds an obstacle from 8 packed doubles: kind, x, y, w, d, h, sin(facing), cos(facing). */
inline Obstacle make_obstacle(const double* o) {
  Obstacle b{};
  b.kind = o[0] == 1.0 ? kTree : kBox;
  b.x = o[1]; b.y = o[2]; b.h = o[5];
  b.hw = o[3] / 2; b.hd = o[4] / 2;
  const double r = o[3] / 2;
  b.r2 = r * r;
  b.ux = -o[6]; b.uy = -o[7];
  b.rx = b.uy; b.ry = -b.ux;
  b.valid = !is_nan(b.x) && !is_nan(b.y) && !is_nan(b.h) && !is_nan(b.hw) && (b.kind == kTree || !is_nan(b.hd));
  return b;
}

/** Ray against a vertical cylinder of radius sqrt(r2), in plan. Returns false on a miss,
 * otherwise the distance along the horizontal ray where it enters and leaves. */
inline bool ray_cylinder(double ox, double oy, double dx, double dy, double r2, double* enter, double* leave) {
  const double b = ox * dx + oy * dy, disc = b * b - (ox * ox + oy * oy - r2);
  if (disc <= 0) return false;
  const double s = sqrtd(disc);
  *enter = max2(0, -b - s);
  *leave = -b + s;
  return true;
}

/** One slab of a ray against an oriented rectangle: p is the offset along the axis, v the
 * ray's speed along it. Narrows [enter, leave]; false when the ray runs parallel outside. */
inline bool ray_slab(double p, double v, double half, double* enter, double* leave) {
  if (absd(v) < 1e-9) return absd(p) < half;
  const double a = (-half - p) / v, b = (half - p) / v;
  *enter = max2(*enter, min2(a, b));
  *leave = min2(*leave, max2(a, b));
  return true;
}

/** engine.js blockedBy: does the ray from point p toward `d` pass under the top of `o`? */
inline bool blocked_by(const Obstacle& o, double px, double py, double pz, const Ray& d) {
  const double flat = d.flat;
  if (flat < 1e-9 || !o.valid) return false;
  double enter = 0, leave = kInf;
  if (o.kind == kTree) {
    if (!ray_cylinder(px - o.x, py - o.y, d.x / flat, d.y / flat, o.r2, &enter, &leave)) return false;
  } else {
    const double qx = px - o.x, qy = py - o.y;
    if (!ray_slab(qx * o.rx + qy * o.ry, (d.x * o.rx + d.y * o.ry) / flat, o.hw, &enter, &leave)) return false;
    if (!ray_slab(qx * o.ux + qy * o.uy, (d.x * o.ux + d.y * o.uy) / flat, o.hd, &enter, &leave)) return false;
  }
  return leave > enter && pz + (enter * d.z) / flat < o.h;
}

/** A panel: centre, size, in-plane axes u (across) and v (up the slope) and its normal.
 * Packed as 14 doubles: x, y, z, w, len, u[3], v[3], normal[3]. */
struct Panel {
  double c[3];
  double w, len;
  double u[3], v[3], n[3];
};

inline Panel make_panel(const double* p) {
  Panel q;
  for (int i = 0; i < 3; i++) { q.c[i] = p[i]; q.u[i] = p[5 + i]; q.v[i] = p[8 + i]; q.n[i] = p[11 + i]; }
  q.w = p[3]; q.len = p[4];
  return q;
}

/** engine.js behindPanel: does the ray from p toward d hit panel q further than 2 cm out? */
inline bool behind_panel(const Panel& q, const double* p, const Ray& d) {
  const double dir[3] = {d.x, d.y, d.z};
  const double c[3] = {q.c[0] - p[0], q.c[1] - p[1], q.c[2] - p[2]};
  const double k = dot3(dir, q.n);
  if (absd(k) < 1e-6) return false;
  const double t = dot3(c, q.n) / k;
  if (t <= 0.02) return false;
  const double hit[3] = {dir[0] * t - c[0], dir[1] * t - c[1], dir[2] * t - c[2]};
  return absd(dot3(hit, q.u)) < q.w / 2 && absd(dot3(hit, q.v)) < q.len / 2;
}

/** engine.js spot: a point at fractions (a, b) of the panel's size from its centre. */
inline void spot(const Panel& q, double a, double b, double* out) {
  for (int i = 0; i < 3; i++) out[i] = q.c[i] + a * q.w * q.u[i] + b * q.len * q.v[i];
}

/** engine.js overlap: separating axis test for two convex outlines given as x, y pairs.
 * Touching outlines do not count as overlapping. */
inline bool convex_overlap(const double* a, int na, const double* b, int nb) {
  const double* polys[2] = {a, b};
  const int sizes[2] = {na, nb};
  for (int k = 0; k < 2; k++) {
    const double* poly = polys[k];
    const int n = sizes[k];
    for (int i = 0; i < n; i++) {
      const double* p = poly + 2 * i;
      const double* q = poly + 2 * ((i + 1) % n);
      const double nx = q[1] - p[1], ny = p[0] - q[0];
      double a0 = kInf, a1 = -kInf, b0 = kInf, b1 = -kInf;
      for (int j = 0; j < na; j++) { const double s = a[2 * j] * nx + a[2 * j + 1] * ny; a0 = min2(a0, s); a1 = max2(a1, s); }
      for (int j = 0; j < nb; j++) { const double s = b[2 * j] * nx + b[2 * j + 1] * ny; b0 = min2(b0, s); b1 = max2(b1, s); }
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}

}  // namespace shade
