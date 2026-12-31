#include "shade.h"

#include "geometry.h"

namespace shade {

namespace {

constexpr double kSpots[5][2] = {{0, 0}, {-0.42, -0.42}, {0.42, -0.42}, {-0.42, 0.42}, {0.42, 0.42}};
constexpr int kNumSpots = 5;

size_t align16(size_t n) { return (n + 15) & ~size_t(15); }

// Slack added to every bounding radius used for culling. Far larger than any rounding in
// the exact tests, so culling only skips pairs that could never hit.
constexpr double kCullSlack = 1e-3;

/** Conservative test: can a ray from within `ra` of point a, heading along unit vector d
 * (in 3D, or in plan when z is 0), pass within `rb` of point b at a positive distance? */
bool may_meet(double wx, double wy, double wz, double dx, double dy, double dz, double reach) {
  const double s = wx * dx + wy * dy + wz * dz;
  if (s < -reach) return false;
  return wx * wx + wy * wy + wz * wz - s * s < reach * reach;
}

bool near_in_plan(const Panel& a, const Panel& b) {
  const double dx = b.c[0] - a.c[0], dy = b.c[1] - a.c[1], d2 = dx * dx + dy * dy;
  const double reach2 = kNeighbourReach * kNeighbourReach;
  // Far from the cut-off the squared distance decides; close to it, defer to the same
  // hypot the JavaScript model calls so rounding cannot flip the answer.
  if (d2 < reach2 * (1 - 1e-9)) return true;
  if (d2 > reach2 * (1 + 1e-9)) return false;
  return shade_hypot(dx, dy) < kNeighbourReach;
}

bool any_obstacle(const Obstacle* obs, int n, const double* p, const Ray& d) {
  for (int k = 0; k < n; k++)
    if (blocked_by(obs[k], p[0], p[1], p[2], d)) return true;
  return false;
}

/** engine.js skyShare: weighted share of the sky dome the panel centre still sees. */
double sky_share(const Panel& panel, const double* centre, const Obstacle* obs, int n_obs, const double* sky, int n_sky) {
  double open = 0, all = 0;
  for (int k = 0; k < n_sky; k++) {
    const double* s = sky + k * kSkyStride;
    const Ray d{s[0], s[1], s[2], s[3]};
    const double w = s[4] * max2(0, dot3(s, panel.n));
    all += w;
    if (!any_obstacle(obs, n_obs, centre, d)) open += w;
  }
  return all != 0 ? open / all : 0;
}

}  // namespace

size_t workspace_bytes(int n_panels, int n_obstacles) {
  return align16(sizeof(Panel) * size_t(n_panels)) + align16(sizeof(Obstacle) * size_t(n_obstacles)) +
         2 * align16(sizeof(int) * size_t(n_panels)) + align16(sizeof(int) * size_t(n_obstacles)) +
         align16(sizeof(double) * 3 * kNumSpots * size_t(n_panels)) + 2 * align16(sizeof(double) * size_t(n_panels)) +
         align16(sizeof(double) * size_t(n_obstacles));
}

int simulate(const Input& in, double* out, void* workspace) {
  if (in.n_panels < 0 || in.n_obstacles < 0 || in.n_steps < 0 || in.n_sky < 0) return -1;
  unsigned char* mem = static_cast<unsigned char*>(workspace);
  Panel* panels = reinterpret_cast<Panel*>(mem);
  mem += align16(sizeof(Panel) * size_t(in.n_panels));
  Obstacle* obs = reinterpret_cast<Obstacle*>(mem);
  mem += align16(sizeof(Obstacle) * size_t(in.n_obstacles));
  int* near = reinterpret_cast<int*>(mem);
  mem += align16(sizeof(int) * size_t(in.n_panels));
  int* near_now = reinterpret_cast<int*>(mem);  // neighbours that may shade at this sun step
  mem += align16(sizeof(int) * size_t(in.n_panels));
  int* obs_now = reinterpret_cast<int*>(mem);  // obstacles that may shade at this sun step
  mem += align16(sizeof(int) * size_t(in.n_obstacles));
  double* spots = reinterpret_cast<double*>(mem);  // 5 sample points per panel
  mem += align16(sizeof(double) * 3 * kNumSpots * size_t(in.n_panels));
  double* spot_reach = reinterpret_cast<double*>(mem);  // farthest sample point from the centre
  mem += align16(sizeof(double) * size_t(in.n_panels));
  double* panel_reach = reinterpret_cast<double*>(mem);  // half diagonal of the panel
  mem += align16(sizeof(double) * size_t(in.n_panels));
  double* obs_reach = reinterpret_cast<double*>(mem);  // radius of the obstacle in plan

  for (int i = 0; i < in.n_panels; i++) {
    panels[i] = make_panel(in.panels + i * kPanelStride);
    double far2 = 0;
    for (int s = 0; s < kNumSpots; s++) {
      double* at = spots + (i * kNumSpots + s) * 3;
      spot(panels[i], kSpots[s][0], kSpots[s][1], at);
      const double ex = at[0] - panels[i].c[0], ey = at[1] - panels[i].c[1], ez = at[2] - panels[i].c[2];
      far2 = max2(far2, ex * ex + ey * ey + ez * ez);
    }
    spot_reach[i] = sqrtd(far2);
    panel_reach[i] = sqrtd(panels[i].w * panels[i].w + panels[i].len * panels[i].len) / 2;
  }
  for (int k = 0; k < in.n_obstacles; k++) {
    obs[k] = make_obstacle(in.obstacles + k * kObstacleStride);
    const Obstacle& b = obs[k];
    obs_reach[k] = b.kind == kTree ? sqrtd(b.r2) : sqrtd(b.hw * b.hw + b.hd * b.hd);
  }
  for (int k = 0; k < in.n_steps; k++) {
    const double m = in.steps[k * kStepStride];
    if (!(m >= 0 && m < 12)) return -2;
  }

  for (int i = 0; i < in.n_panels; i++) {
    const Panel& p = panels[i];
    const double* pts = spots + i * kNumSpots * 3;
    int n_near = 0;
    for (int j = 0; j < in.n_panels; j++)
      if (j != i && near_in_plan(p, panels[j])) near[n_near++] = j;

    const double sky = sky_share(p, pts, obs, in.n_obstacles, in.sky, in.n_sky);
    const double dome = (1 + p.n[2]) / 2, ground = ((1 - p.n[2]) / 2) * 0.2;
    double* o = out + i * kOutStride;
    for (int m = 0; m < kOutStride; m++) o[m] = 0;

    for (int k = 0; k < in.n_steps; k++) {
      const double* s = in.steps + k * kStepStride;
      const int month = int(s[0]);
      const Ray d{s[1], s[2], s[3], s[4]};
      const double direct = s[5] * max2(0, dot3(s + 1, p.n)), soft = s[6] * dome, bounce = s[7] * ground;
      const double scale = s[8];
      o[12] += (direct + soft + bounce) * scale;

      double lit = 0;
      if (direct > 0) {
        // Keep only the panels and obstacles this sun direction could carry a shadow from.
        // The exact tests below decide; this only skips pairs that cannot meet.
        int n_now = 0, n_obs = 0;
        for (int q = 0; q < n_near; q++) {
          const Panel& o = panels[near[q]];
          if (may_meet(o.c[0] - p.c[0], o.c[1] - p.c[1], o.c[2] - p.c[2], d.x, d.y, d.z,
                       spot_reach[i] + panel_reach[near[q]] + kCullSlack))
            near_now[n_now++] = near[q];
        }
        if (d.flat >= 1e-9) {
          const double hx = d.x / d.flat, hy = d.y / d.flat;
          for (int b = 0; b < in.n_obstacles; b++)
            if (obs[b].valid && may_meet(obs[b].x - p.c[0], obs[b].y - p.c[1], 0, hx, hy, 0,
                                         spot_reach[i] + obs_reach[b] + kCullSlack))
              obs_now[n_obs++] = b;
        }
        int shaded = 0;
        for (int sp = 0; sp < kNumSpots; sp++) {
          const double* at = pts + sp * 3;
          bool hit = false;
          for (int b = 0; !hit && b < n_obs; b++) hit = blocked_by(obs[obs_now[b]], at[0], at[1], at[2], d);
          for (int q = 0; !hit && q < n_now; q++) hit = behind_panel(panels[near_now[q]], at, d);
          if (hit) shaded++;
        }
        // Cells are wired in chains, so shade costs about twice its area.
        lit = direct * max2(0, 1 - double(2 * shaded) / kNumSpots);
      }
      o[month] += (lit + soft * sky + bounce) * scale;
    }
  }
  return 0;
}

}  // namespace shade
