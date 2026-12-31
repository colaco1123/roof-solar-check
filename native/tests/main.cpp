#include <cmath>
#include <cstdio>

#include "check.h"

namespace check {
std::vector<Case>& registry() {
  static std::vector<Case> cases;
  return cases;
}
int failures = 0;
}  // namespace check

// The native build has libm; the WebAssembly build imports Math.hypot instead.
extern "C" double shade_hypot(double x, double y) { return std::hypot(x, y); }

int main() {
  int failed_cases = 0;
  for (const auto& c : check::registry()) {
    const int before = check::failures;
    c.run();
    const bool ok = check::failures == before;
    std::printf("%s %s\n", ok ? "ok  " : "FAIL", c.name);
    if (!ok) failed_cases++;
  }
  std::printf("%zu cases, %d failed\n", check::registry().size(), failed_cases);
  return failed_cases ? 1 : 0;
}
