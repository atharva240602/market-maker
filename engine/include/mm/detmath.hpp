#pragma once

#include <cmath>
#include <cstdint>
#include <cstring>

// log and exp built only from +, -, *, / so every platform produces the same bits.
// The standard library versions differ in the last digit between compilers, which would
// make a round replayed on the server drift away from the one played in the browser.
namespace mm {

inline double det_log(double x) {
    std::uint64_t bits;
    std::memcpy(&bits, &x, 8);
    int e = static_cast<int>((bits >> 52) & 0x7ff) - 1023;
    bits = (bits & 0x000fffffffffffffULL) | 0x3ff0000000000000ULL;
    double m;
    std::memcpy(&m, &bits, 8);  // x = m * 2^e with m in [1, 2)
    if (m > 1.4142135623730951) { m *= 0.5; ++e; }
    const double s = (m - 1.0) / (m + 1.0), s2 = s * s;
    double sum = 0.0;
    for (int k = 23; k >= 1; k -= 2) sum = sum * s2 + 1.0 / k;
    return 2.0 * s * sum + e * 0.69314718055994530942;
}

inline double det_exp(double x) {
    if (x < -700.0) return 0.0;
    const double k = std::floor(x / 0.69314718055994530942 + 0.5);
    const double r = x - k * 0.69314718055994530942;
    double sum = 1.0;
    for (int n = 16; n >= 1; --n) sum = 1.0 + sum * r / n;
    return std::ldexp(sum, static_cast<int>(k));
}

}  // namespace mm
