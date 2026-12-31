#include <cmath>

#include "check.h"
#include "geometry.h"

using namespace shade;

namespace {
const double D = M_PI / 180;

Ray toward(double alt_deg, double az_deg) {
  const double a = alt_deg * D, z = az_deg * D;
  const double x = std::cos(a) * std::sin(z), y = std::cos(a) * std::cos(z);
  return {x, y, std::sin(a), std::hypot(x, y)};
}
Obstacle box(double x, double y, double w, double d, double h, double facing_deg = 180) {
  const double o[8] = {0, x, y, w, d, h, std::sin(facing_deg * D), std::cos(facing_deg * D)};
  return make_obstacle(o);
}
Obstacle tree(double x, double y, double across, double h) {
  const double o[8] = {1, x, y, across, 0, h, std::sin(M_PI), std::cos(M_PI)};
  return make_obstacle(o);
}
}  // namespace

TEST(ray_cylinder_enters_and_leaves) {
  double in = 0, out = 0;
  // Start 5 m west of a 1 m radius column, heading east.
  CHECK(ray_cylinder(-5, 0, 1, 0, 1, &in, &out));
  CHECK_NEAR(in, 4, 1e-12);
  CHECK_NEAR(out, 6, 1e-12);
  // Passing 1.5 m to the side misses; grazing the edge exactly does not count.
  CHECK(!ray_cylinder(-5, 1.5, 1, 0, 1, &in, &out));
  CHECK(!ray_cylinder(-5, 1, 1, 0, 1, &in, &out));
  // From inside, the entry clamps to the start point.
  CHECK(ray_cylinder(0.2, 0, 1, 0, 1, &in, &out));
  CHECK_NEAR(in, 0, 0);
  CHECK_NEAR(out, 0.8, 1e-12);
  // Behind the start point: the interval lies at negative distances.
  CHECK(ray_cylinder(5, 0, 1, 0, 1, &in, &out));
  CHECK(out < in);
}

TEST(ray_slab_narrows_or_rejects) {
  double in = 0, out = kInf;
  CHECK(ray_slab(-3, 1, 1, &in, &out));  // slab from 2 to 4
  CHECK_NEAR(in, 2, 1e-12);
  CHECK_NEAR(out, 4, 1e-12);
  CHECK(ray_slab(-2.5, 1, 1, &in, &out));  // slab from 1.5 to 3.5 keeps 2 to 3.5
  CHECK_NEAR(in, 2, 1e-12);
  CHECK_NEAR(out, 3.5, 1e-12);
  double a = 0, b = kInf;
  CHECK(ray_slab(0.5, 0, 1, &a, &b));   // parallel, inside: no change
  CHECK(a == 0 && b == kInf);
  CHECK(!ray_slab(1.5, 0, 1, &a, &b));  // parallel, outside
  CHECK(!ray_slab(1.0, 0, 1, &a, &b));  // parallel, on the face counts as outside
}

TEST(box_blocks_only_below_its_top_and_toward_it) {
  // The same cases as tests/roof.test.mjs: a 3 m wall 5 m to the south.
  const Obstacle wall = box(0, -5, 10, 1, 3);
  CHECK(blocked_by(wall, 0, 0, 0, toward(20, 180)));
  CHECK(!blocked_by(wall, 0, 0, 0, toward(45, 180)));
  CHECK(!blocked_by(wall, 0, 0, 0, toward(17, 0)));
  // Raising the point by 2 m clears the wall at 20 degrees.
  CHECK(!blocked_by(wall, 0, 0, 2, toward(20, 180)));
  // Far to the side of the wall's end.
  CHECK(!blocked_by(wall, 8, 0, 0, toward(20, 180)));
  // Straight up never counts.
  CHECK(!blocked_by(wall, 0, 0, 0, Ray{0, 0, 1, 0}));
}

TEST(box_respects_its_orientation) {
  // A 4 m by 0.4 m slab turned to face south-east, 3 m east of the point.
  const Obstacle turned = box(3, 0, 4, 0.4, 10, 135);
  const Obstacle square = box(3, 0, 4, 0.4, 10, 180);
  // Due east the turned slab is crossed at an angle and the unturned one end on.
  CHECK(blocked_by(turned, 0, 0, 0, toward(5, 90)));
  CHECK(blocked_by(square, 0, 0, 0, toward(5, 90)));
  // Aim at a point 4 m east and 1.2 m north: the unturned slab (y within 0.2 m) is passed
  // by, but the turned one, running north-east to south-west, lies across the path.
  const double az = std::atan2(4, 1.2) / D;
  CHECK(!blocked_by(square, 0, 0, 0, toward(5, az)));
  CHECK(blocked_by(turned, 0, 0, 0, toward(5, az)));
}

TEST(tree_blocks_like_a_column) {
  const Obstacle t = tree(0, -5, 1, 3);
  CHECK(blocked_by(t, 0, 0, 0, toward(20, 180)));
  CHECK(!blocked_by(t, 0, 0, 0, toward(45, 180)));
  CHECK(!blocked_by(t, 0, 0, 0, toward(17, 0)));
  CHECK(!blocked_by(t, 3, 0, 0, toward(20, 180)));
  // Inside the crown everything below its top is shaded.
  CHECK(blocked_by(t, 0, -5, 1, toward(60, 90)));
}

TEST(nan_sizes_never_block) {
  const double o[8] = {0, 0, -5, 10, NAN, 3, 0, -1};
  const Obstacle b = make_obstacle(o);
  CHECK(!b.valid);
  CHECK(!blocked_by(b, 0, 0, 0, toward(20, 180)));
}

TEST(behind_panel_hits_the_rectangle_only) {
  // A flat 1 m by 2 m panel 1 m above the origin, long side north-south.
  const double packed[14] = {0, 0, 1, 1, 2, 1, 0, 0, 0, 1, 0, 0, 0, 1};
  const Panel q = make_panel(packed);
  const double below[3] = {0, 0, 0}, beside[3] = {2, 0, 0}, above[3] = {0, 0, 2};
  CHECK(behind_panel(q, below, Ray{0, 0, 1, 0}));
  CHECK(!behind_panel(q, beside, Ray{0, 0, 1, 0}));
  CHECK(!behind_panel(q, above, Ray{0, 0, 1, 0}));  // panel is behind the ray
  // Slanted rays: 0.9 m north at the panel's height is inside, 1.1 m is not.
  const double n1 = std::hypot(0.9, 1), n2 = std::hypot(1.1, 1);
  CHECK(behind_panel(q, below, Ray{0, 0.9 / n1, 1 / n1, 0.9 / n1}));
  CHECK(!behind_panel(q, below, Ray{0, 1.1 / n2, 1 / n2, 1.1 / n2}));
  // A ray in the panel's plane never hits it.
  const double level[3] = {-3, 0, 1};
  CHECK(!behind_panel(q, level, Ray{1, 0, 0, 1}));
  // Within 2 cm of the plane does not count as shade (a panel never shades itself).
  const double touching[3] = {0, 0, 0.99};
  CHECK(!behind_panel(q, touching, Ray{0, 0, 1, 0}));
}

TEST(spot_points_sit_on_the_panel) {
  const double s = std::sin(20 * D), c = std::cos(20 * D);
  const double packed[14] = {1, 2, 0.5, 1.13, 2.28, 1, 0, 0, 0, c, s, 0, -s, c};
  const Panel q = make_panel(packed);
  double at[3];
  spot(q, 0, 0, at);
  CHECK(at[0] == 1 && at[1] == 2 && at[2] == 0.5);
  spot(q, 0.42, 0.42, at);
  CHECK_NEAR(at[0], 1 + 0.42 * 1.13, 1e-12);
  CHECK_NEAR(at[1], 2 + 0.42 * 2.28 * c, 1e-12);
  CHECK_NEAR(at[2], 0.5 + 0.42 * 2.28 * s, 1e-12);
}

TEST(convex_overlap_separating_axes) {
  const double a[8] = {0, 0, 2, 0, 2, 2, 0, 2};
  const double inside[8] = {0.5, 0.5, 1.5, 0.5, 1.5, 1.5, 0.5, 1.5};
  const double apart[8] = {3, 0, 4, 0, 4, 1, 3, 1};
  const double touching[8] = {2, 0, 3, 0, 3, 2, 2, 2};
  const double crossing[8] = {1, 1, 3, 1, 3, 3, 1, 3};
  CHECK(convex_overlap(a, 4, inside, 4));
  CHECK(convex_overlap(inside, 4, a, 4));
  CHECK(!convex_overlap(a, 4, apart, 4));
  CHECK(!convex_overlap(a, 4, touching, 4));
  CHECK(convex_overlap(a, 4, crossing, 4));
  // A diamond whose bounding box overlaps the square but whose edge separates them:
  // only an axis from the diamond finds the gap.
  const double diamond[8] = {2.6, 1.6, 3.6, 2.6, 2.6, 3.6, 1.6, 2.6};
  CHECK(!convex_overlap(a, 4, diamond, 4));
  const double tri[6] = {1, -1, 3, 1, 1, 1};
  CHECK(convex_overlap(a, 4, tri, 3));
}
