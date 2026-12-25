#pragma once

#include <cstdint>
#include <vector>

#include "mm/book.hpp"
#include "mm/market.hpp"

namespace mm {

struct Arrival {
    bool present = false;
    bool informed = false;
    Side side = Side::Buy;  // noise traders only; informed traders choose by value
    int units = 1;
    double slack = 0;       // noise trader: worst price accepted, as distance from mid
    double estimate = 0;    // informed trader: noisy view of the true value
};

// Everything in a session that does not depend on what the desk does: prices and who turns up.
// Built up front from the seed, so two desks on the same seed face exactly the same day.
struct Tape {
    std::vector<double> mid;    // M: public
    std::vector<double> value;  // V: hidden from the desk
    std::vector<Arrival> arrivals;
};

Tape make_tape(const Scenario& s, std::uint32_t seed);

}  // namespace mm
