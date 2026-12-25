#pragma once

#include <array>
#include <cstdint>
#include <vector>

#include "mm/market.hpp"

namespace mm {

// Who took the other side of a desk trade.
//   Noise    : traded without knowing the true value
//   Informed : knew it
//   Rival    : a faster market maker hit a stale desk quote
//   Taken    : the desk itself crossed the spread to flatten
enum class Counterparty : std::uint8_t { Noise, Informed, Rival, Taken };

struct Fill {
    int step;
    int qty;         // signed: positive when the desk bought
    double price;
    double mid;      // M at the fill
    double value;    // V at the fill
    double fee;
    Counterparty who;
};

struct Buckets {
    double spread = 0, adverse = 0, inventory = 0;
    int fills = 0;
    double sum() const { return spread + adverse + inventory; }
};

// Net P&L = spread + adverse + inventory - closing - fees, exactly, for any horizon.
struct Attribution {
    int horizon = 0;
    Buckets total;
    std::array<Buckets, 4> by;   // indexed by Counterparty
    double closing = 0;          // cost of crossing the spread to end flat
    double fees = 0;             // includes charges on the closing trade
    double net = 0;
};

Attribution attribute(const std::vector<Fill>& fills, const std::vector<double>& mid, int horizon,
                      double closing, double closing_fee);

}  // namespace mm
