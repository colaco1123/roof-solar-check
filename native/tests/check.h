// A very small test harness: TEST registers a function, CHECK records failures.
#pragma once

#include <cmath>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace check {

struct Case {
  const char* name;
  std::function<void()> run;
};
std::vector<Case>& registry();
extern int failures;

struct Register {
  Register(const char* name, std::function<void()> run) { registry().push_back({name, std::move(run)}); }
};

inline void fail(const char* file, int line, const std::string& what) {
  std::fprintf(stderr, "  %s:%d: %s\n", file, line, what.c_str());
  failures++;
}

}  // namespace check

#define TEST(name)                                         \
  static void name();                                      \
  static check::Register register_##name(#name, name);     \
  static void name()

#define CHECK(cond) \
  do { if (!(cond)) check::fail(__FILE__, __LINE__, "CHECK(" #cond ")"); } while (0)

#define CHECK_NEAR(a, b, tol)                                                                        \
  do {                                                                                               \
    const double va_ = (a), vb_ = (b);                                                               \
    if (!(std::fabs(va_ - vb_) <= (tol)))                                                            \
      check::fail(__FILE__, __LINE__, std::string(#a " = ") + std::to_string(va_) + ", wanted " +     \
                                          std::to_string(vb_));                                     \
  } while (0)
