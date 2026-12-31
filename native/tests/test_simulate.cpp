#include <cmath>
#include <cstdint>
#include <vector>

#include "check.h"
#include "geometry.h"
#include "shade.h"

using namespace shade;

namespace {
const double D = M_PI / 180;

struct Scene {
  std::vector<double> panels, obstacles, steps, sky;
  int n_panels() const { return int(panels.size() / kPanelStride); }
  int n_obstacles() const { return int(obstacles.size() / kObstacleStride); }
  int n_steps() const { return int(steps.size() / kStepStride); }
  int n_sky() const { return int(sky.size() / kSkyStride); }
};

void push_dir(std::vector<double>& v, double alt, double az) {
  const double x = std::cos(alt) * std::sin(az), y = std::cos(alt) * std::cos(az);
  v.insert(v.end(), {x, y, std::sin(alt), std::hypot(x, y)});
}

/** Rows of panels facing south at `tilt`, like layout() makes on a flat roof. */
void add_rows(Scene& s, int across, int rows, double pitch, double tilt_deg) {
  const double t = tilt_deg * D, w = 1.13, len = 2.28;
  for (int r = 0; r < rows; r++)
    for (int c = 0; c < across; c++) {
      const double x = (c - (across - 1) / 2.0) * (w + 0.02), y = (r - (rows - 1) / 2.0) * pitch;
      s.panels.insert(s.panels.end(), {x, y, 0.3 + len / 2 * std::sin(t), w, len, 1, 0, 0, 0, std::cos(t), std::sin(t),
                                       0, -std::sin(t), std::cos(t)});
    }
}
void add_obstacle(Scene& s, int kind, double x, double y, double w, double d, double h, double facing_deg) {
  s.obstacles.insert(s.obstacles.end(), {double(kind), x, y, w, d, h, std::sin(facing_deg * D), std::cos(facing_deg * D)});
}
/** A crude year of sun: each month gets hourly steps along an arc. */
void add_year(Scene& s, double lat_deg) {
  for (int m = 0; m < 12; m++) {
    const double dec = 23.45 * D * std::sin(2 * M_PI * (284 + 15 + 30.4 * m) / 365), lat = lat_deg * D;
    for (double h = -7; h <= 7; h += 1) {
      const double ha = h * 15 * D;
      const double alt = std::asin(std::sin(lat) * std::sin(dec) + std::cos(lat) * std::cos(dec) * std::cos(ha));
      if (alt < 2 * D) continue;
      const double az = std::atan2(-std::cos(dec) * std::sin(ha),
                                   std::sin(dec) * std::cos(lat) - std::cos(dec) * std::cos(ha) * std::sin(lat));
      s.steps.push_back(m);
      push_dir(s.steps, alt, az);
      s.steps.insert(s.steps.end(), {0.5 * std::sin(alt), 0.1, 0.4 * std::sin(alt) + 0.1, 30 * 0.54 * 0.78});
    }
  }
}
void add_sky(Scene& s) {
  for (int e = 5; e < 90; e += 10)
    for (int a = 0; a < 360; a += 15) {
      push_dir(s.sky, e * D, a * D);
      s.sky.push_back(std::cos(e * D));
    }
}

std::vector<double> run(const Scene& s) {
  std::vector<double> out(size_t(s.n_panels()) * kOutStride, -1);
  std::vector<unsigned char> work(workspace_bytes(s.n_panels(), s.n_obstacles()) + 16);
  const Input in{s.panels.data(), s.n_panels(), s.obstacles.data(), s.n_obstacles(),
                 s.steps.data(), s.n_steps(), s.sky.data(), s.n_sky()};
  const int code = simulate(in, out.data(), work.data());
  CHECK(code == 0);
  return out;
}

/** The model written the slow way, every point against every obstacle and neighbour, as
 * engine.js does it. simulate() culls pairs that cannot meet and must agree exactly. */
std::vector<double> brute_force(const Scene& s) {
  const double spots[5][2] = {{0, 0}, {-0.42, -0.42}, {0.42, -0.42}, {-0.42, 0.42}, {0.42, 0.42}};
  std::vector<Panel> panels;
  std::vector<Obstacle> obs;
  for (int i = 0; i < s.n_panels(); i++) panels.push_back(make_panel(&s.panels[i * kPanelStride]));
  for (int k = 0; k < s.n_obstacles(); k++) obs.push_back(make_obstacle(&s.obstacles[k * kObstacleStride]));
  auto blocked = [&](const double* at, const Ray& d) {
    for (const auto& o : obs) if (blocked_by(o, at[0], at[1], at[2], d)) return true;
    return false;
  };
  std::vector<double> out(size_t(s.n_panels()) * kOutStride, 0);
  for (int i = 0; i < s.n_panels(); i++) {
    const Panel& p = panels[i];
    double centre[3];
    spot(p, 0, 0, centre);
    double open = 0, all = 0;
    for (int k = 0; k < s.n_sky(); k++) {
      const double* q = &s.sky[k * kSkyStride];
      const double w = q[4] * max2(0, dot3(q, p.n));
      all += w;
      if (!blocked(centre, Ray{q[0], q[1], q[2], q[3]})) open += w;
    }
    const double sky = all ? open / all : 0, dome = (1 + p.n[2]) / 2, ground = ((1 - p.n[2]) / 2) * 0.2;
    for (int k = 0; k < s.n_steps(); k++) {
      const double* st = &s.steps[k * kStepStride];
      const Ray d{st[1], st[2], st[3], st[4]};
      const double direct = st[5] * max2(0, dot3(st + 1, p.n)), soft = st[6] * dome, bounce = st[7] * ground;
      out[i * kOutStride + 12] += (direct + soft + bounce) * st[8];
      double lit = 0;
      if (direct > 0) {
        int shaded = 0;
        for (const auto& a : spots) {
          double at[3];
          spot(p, a[0], a[1], at);
          bool hit = blocked(at, d);
          for (int j = 0; !hit && j < s.n_panels(); j++) {
            const Panel& q = panels[j];
            if (j != i && std::hypot(q.c[0] - p.c[0], q.c[1] - p.c[1]) < 9) hit = behind_panel(q, at, d);
          }
          shaded += hit;
        }
        lit = direct * max2(0, 1 - double(2 * shaded) / 5);
      }
      out[i * kOutStride + int(st[0])] += (lit + soft * sky + bounce) * st[8];
    }
  }
  return out;
}

double month_sum(const std::vector<double>& out, int i) {
  double t = 0;
  for (int m = 0; m < 12; m++) t += out[i * kOutStride + m];
  return t;
}

uint64_t rng = 88172645463325252ull;
double uniform(double lo, double hi) {
  rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17;
  return lo + (hi - lo) * double(rng >> 11) / double(1ull << 53);
}
}  // namespace

TEST(open_panel_keeps_all_its_light) {
  Scene s;
  add_rows(s, 1, 1, 3, 15);
  add_year(s, 18.5);
  add_sky(s);
  const auto out = run(s);
  double open = 0;
  for (int m = 0; m < 12; m++) CHECK(out[m] > 0);
  CHECK_NEAR(month_sum(out, 0), out[12], 1e-9 * out[12]);
  for (int k = 0; k < s.n_steps(); k++) {
    const double* st = &s.steps[k * kStepStride];
    const double n[3] = {0, -std::sin(15 * D), std::cos(15 * D)};
    open += (st[5] * std::fmax(0, dot3(st + 1, n)) + st[6] * (1 + n[2]) / 2 + st[7] * (1 - n[2]) / 2 * 0.2) * st[8];
  }
  CHECK_NEAR(out[12], open, 1e-9 * open);
}

TEST(wall_to_the_south_costs_light_and_wall_to_the_north_less) {
  Scene south, north;
  for (Scene* s : {&south, &north}) { add_rows(*s, 3, 2, 3, 15); add_year(*s, 18.5); add_sky(*s); }
  add_obstacle(south, 0, 0, -6, 14, 2, 8, 180);
  add_obstacle(north, 0, 0, 6, 14, 2, 8, 180);
  const auto a = run(south), b = run(north);
  double ta = 0, tb = 0, open = 0;
  for (int i = 0; i < south.n_panels(); i++) { ta += month_sum(a, i); tb += month_sum(b, i); open += a[i * kOutStride + 12]; }
  CHECK(ta < 0.8 * open);
  CHECK(tb > ta && tb < open);
}

TEST(rows_too_close_shade_each_other) {
  Scene tight, loose;
  add_rows(tight, 1, 2, 2.3, 30);
  add_rows(loose, 1, 2, 8, 30);
  for (Scene* s : {&tight, &loose}) { add_year(*s, 40); add_sky(*s); }
  const auto a = run(tight), b = run(loose);
  // The back (north) row is panel 1; only it loses light to the front row.
  CHECK(month_sum(a, 1) < month_sum(b, 1) * 0.97);
  CHECK_NEAR(month_sum(a, 0), month_sum(b, 0), 1e-9 * month_sum(b, 0));
}

TEST(culling_matches_brute_force_exactly) {
  for (int trial = 0; trial < 12; trial++) {
    Scene s;
    add_rows(s, 2 + trial % 4, 2 + trial % 3, uniform(2.2, 4), uniform(0, 35));
    for (int k = 0; k < 2 + trial % 4; k++)
      add_obstacle(s, k % 2, uniform(-8, 8), uniform(-8, 8), uniform(0.5, 6), uniform(0.5, 6), uniform(0.5, 9),
                   uniform(0, 360));
    add_year(s, uniform(-45, 45));
    add_sky(s);
    const auto fast = run(s), slow = brute_force(s);
    bool same = fast.size() == slow.size();
    for (size_t i = 0; same && i < fast.size(); i++) same = fast[i] == slow[i];
    CHECK(same);
  }
}

TEST(rejects_bad_input) {
  Scene s;
  add_rows(s, 1, 1, 3, 15);
  add_year(s, 18.5);
  s.steps[0] = 12;  // month out of range
  std::vector<double> out(kOutStride);
  std::vector<unsigned char> work(workspace_bytes(1, 0));
  const Input in{s.panels.data(), 1, nullptr, 0, s.steps.data(), s.n_steps(), nullptr, 0};
  CHECK(simulate(in, out.data(), work.data()) == -2);
  const Input negative{s.panels.data(), -1, nullptr, 0, nullptr, 0, nullptr, 0};
  CHECK(simulate(negative, out.data(), work.data()) == -1);
}
