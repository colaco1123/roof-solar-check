cmake_minimum_required(VERSION 3.16)
project(roof_shade CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Same arithmetic as the JavaScript reference: no fused multiply-add, no reassociation.
add_compile_options(-ffp-contract=off -Wall -Wextra -Werror)

add_library(shade STATIC src/shade.cpp)
target_include_directories(shade PUBLIC src)
find_library(MATH_LIBRARY m)
if(MATH_LIBRARY)
  target_link_libraries(shade PUBLIC ${MATH_LIBRARY})
endif()

enable_testing()
add_executable(shade_tests tests/main.cpp tests/test_geometry.cpp tests/test_simulate.cpp)
target_link_libraries(shade_tests PRIVATE shade)
add_test(NAME shade_tests COMMAND shade_tests)

# The browser build. Needs clang and wasm-ld with the wasm32 target.
add_custom_target(wasm
  COMMAND ${CMAKE_COMMAND} -E env sh ${CMAKE_CURRENT_SOURCE_DIR}/build-wasm.sh ${CMAKE_CURRENT_SOURCE_DIR}/../shade.wasm
  COMMENT "Building shade.wasm"
  VERBATIM)
