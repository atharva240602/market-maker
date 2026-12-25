#include <algorithm>
#include <cmath>
#include <stdexcept>

#include "mm/detmath.hpp"
#include "mm/session.hpp"

namespace mm {
namespace {

// Quotes `half` ticks either side of a centre shifted `shift` ticks from the mid.
Quote around(double half, double shift, int units) { return {half - shift, half + shift, units, units}; }

// Fixed spread, optionally leaning against inventory and with recent flow.
//   skew  : holding stock lowers both quotes, so the next trade is more likely a sale
//   lean  : net buying suggests informed buyers, so raise both quotes
//   widen : one-sided flow in either direction asks for more spread
class Linear : public Strategy {
public:
    explicit Linear(const StrategyParams& p) : p_(p) {}
    Quote quote(const PublicView& v) override {
        const double half = p_.width + p_.widen * std::abs(v.flow);
        return around(half, p_.lean * v.flow - p_.skew * v.inventory, p_.units);
    }
private:
    StrategyParams p_;
};

// Avellaneda and Stoikov (2008), "High-frequency trading in a limit order book".
class AvellanedaStoikov : public Strategy {
public:
    explicit AvellanedaStoikov(const StrategyParams& p) : p_(p) {
        if (!(p.gamma > 0) || !(p.k > 0)) throw std::invalid_argument("gamma and k must be positive");
        base_ = det_log(1.0 + p.gamma / p.k) / p.gamma;
    }
    Quote quote(const PublicView& v) override {
        const double risk = p_.gamma * v.step_vol * v.step_vol * (v.steps - v.step);
        return around((0.5 * risk + base_) / v.tick, -v.inventory * risk / v.tick, p_.units);
    }
private:
    StrategyParams p_;
    double base_;
};

}  // namespace

std::unique_ptr<Strategy> make_strategy(const std::string& name, const StrategyParams& params) {
    StrategyParams p = params;
    if (name == "as") return std::make_unique<AvellanedaStoikov>(p);
    if (name == "fixed") p.skew = p.lean = p.widen = 0;
    else if (name == "skew") p.lean = p.widen = 0;
    else if (name != "flow") throw std::invalid_argument("unknown strategy: " + name);
    return std::make_unique<Linear>(p);
}

// From `mm_cli tune`, on seeds 1 to 120. Results are always reported on other seeds.
StrategyParams tuned(const std::string& strategy, const Scenario& s) {
    struct Row { const char* scenario; double base, skew_width, skew, gamma, k, width, flow_skew, lean, widen; };
    static const Row rows[] = {
        {"midcap", 7.8, 7.8, 1.95, 0.0060, 2.56, 9.0, 0.25, 2.35, 1.25},
        {"results-day", 12.0, 13.8, 3.0, 0.0041, 1.45, 13.8, 3.0, 3.6, 1.9},
        {"nifty", 15.0, 17.25, 3.75, 0.00059, 0.58, 19.5, 0.45, 4.5, 2.4},
        {"practice", 7.8, 6.6, 1.95, 0.0030, 3.66, 5.5, 0.45, 0.8, 0.6},
    };
    const Row* row = &rows[0];
    for (const Row& r : rows) if (s.id == r.scenario) row = &r;
    StrategyParams p;
    p.gamma = row->gamma;
    p.k = row->k;
    p.width = strategy == "flow" ? row->width : strategy == "skew" ? row->skew_width : row->base;
    p.skew = strategy == "flow" ? row->flow_skew : strategy == "skew" ? row->skew : 0;
    if (strategy == "flow") { p.lean = row->lean; p.widen = row->widen; }
    return p;
}

}  // namespace mm
