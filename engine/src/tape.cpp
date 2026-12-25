#include "mm/tape.hpp"

#include <cmath>

#include "mm/detmath.hpp"
#include "pricer/rng.hpp"

namespace mm {
namespace {

struct Stream {
    pricer::Xoshiro256pp rng;
    Stream(std::uint32_t seed, int id) : rng(pricer::stream_seed(seed, id)) {}
    double uniform() { return rng.uniform(); }
    double exponential() { return -det_log(rng.uniform()); }
    double normal() {
        double u, v, s;
        do {
            u = 2.0 * rng.uniform() - 1.0;
            v = 2.0 * rng.uniform() - 1.0;
            s = u * u + v * v;
        } while (s >= 1.0 || s == 0.0);
        return u * std::sqrt(-2.0 * det_log(s) / s);
    }
};

}  // namespace

// Public price P is a random walk everyone sees. Private news N jumps; the public learns it
// gradually through A, which closes the gap at a constant rate.
//     mid   M = P + A        value V = P + N
// so V - M is exactly what informed traders know and the desk does not. P's noise hides A's
// drift; without it the slope of the mid would give the news away.
Tape make_tape(const Scenario& s, std::uint32_t seed) {
    Tape t;
    t.mid.reserve(s.steps);
    t.value.reserve(s.steps);
    t.arrivals.reserve(s.steps);

    Stream price(seed, 1), news(seed, 2), flow(seed, 3);
    const double day = s.minutes / market(s.market).session_minutes;
    const double sigma = s.spot * s.daily_vol * std::sqrt(day / s.steps);
    const double leak = 1.0 - det_exp(-0.69314718055994530942 / s.news_half_life);

    double p = s.spot, n = 0.0, a = 0.0;
    for (int i = 0; i < s.steps; ++i) {
        p += sigma * price.normal();
        a += leak * (n - a);
        // Draw every variate every step so changing one parameter does not reshuffle the rest.
        const double jump_u = news.uniform(), jump = news.normal();
        if (jump_u < s.news_rate) n += s.spot * s.news_size * jump;

        t.mid.push_back(p + a);
        t.value.push_back(p + n);

        Arrival r;
        const double u_present = flow.uniform(), u_informed = flow.uniform(), u_side = flow.uniform(),
                     u_size = flow.uniform(), e_slack = flow.exponential(), z = flow.normal();
        r.present = u_present < s.arrival;
        r.informed = u_informed < s.informed;
        r.side = u_side < 0.5 ? Side::Buy : Side::Sell;
        r.units = u_size < 0.6 ? 1 : u_size < 0.9 ? 2 : 3;
        r.slack = s.spot * (s.slack_min + s.slack_mean * e_slack);
        r.estimate = p + n + s.spot * s.informed_noise * z;
        t.arrivals.push_back(r);
    }
    return t;
}

}  // namespace mm
