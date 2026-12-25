cmake_minimum_required(VERSION 3.20)
project(twoway_engine VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

add_library(engine STATIC
  src/book.cpp src/market.cpp src/tape.cpp src/pnl.cpp src/session.cpp src/strategy.cpp
  src/pricer/black_scholes.cpp src/pricer/monte_carlo.cpp src/pricer/binomial.cpp src/pricer/market.cpp)
target_include_directories(engine PUBLIC include)
if(MSVC)
  target_compile_options(engine PRIVATE /W4 /fp:precise /utf-8)
else()
  # No fused multiply-add: replays must match bit for bit across machines.
  target_compile_options(engine PRIVATE -Wall -Wextra -Wpedantic -ffp-contract=off)
endif()

if(EMSCRIPTEN)
  add_executable(twoway wasm/mm_bindings.cpp wasm/pricer_bindings.cpp)
  target_link_libraries(twoway PRIVATE engine)
  target_compile_options(engine PRIVATE -fwasm-exceptions)
  target_compile_options(twoway PRIVATE -fwasm-exceptions)
  # DYNAMIC_EXECUTION=0: Cloudflare Workers and our own security policy both forbid eval.
  target_link_options(twoway PRIVATE -lembind -fwasm-exceptions
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createEngine -sENVIRONMENT=web,worker,node
    -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0)
  return()
endif()

find_package(Threads REQUIRED)
target_link_libraries(engine PUBLIC Threads::Threads)
add_executable(mm_cli apps/mm_cli.cpp)
target_link_libraries(mm_cli PRIVATE engine)

include(FetchContent)
FetchContent_Declare(googletest
  URL https://github.com/google/googletest/archive/refs/tags/v1.15.2.zip
  DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
set(gtest_force_shared_crt ON CACHE BOOL "" FORCE)
set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(googletest)
enable_testing()
add_executable(engine_tests
  tests/test_mm.cpp
  tests/pricer/test_black_scholes.cpp tests/pricer/test_monte_carlo.cpp
  tests/pricer/test_binomial.cpp tests/pricer/test_market.cpp)
target_link_libraries(engine_tests PRIVATE engine GTest::gtest_main)
include(GoogleTest)
gtest_discover_tests(engine_tests)
