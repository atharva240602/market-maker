#include <gtest/gtest.h>

#include <cmath>

#include "mm/detmath.hpp"
#include "mm/session.hpp"
#include "pricer/rng.hpp"

using namespace mm;

// ---- deterministic maths -----------------------------------------------------------

TEST(DetMath, MatchesStandardLibrary) {
    for (double x = 1e-12; x < 1e6; x *= 1.37) EXPECT_NEAR(det_log(x), std::log(x), 1e-14 * std::max(1.0, std::abs(std::log(x))));
    for (double x = -30; x < 30; x += 0.173) EXPECT_NEAR(det_exp(x) / std::exp(x), 1.0, 1e-14);
}

// ---- order book ----------------------------------------------------------------------

TEST(Book, BestPriceThenOldestFirst) {
    OrderBook b;
    const auto late_better = [&] { return b.add(Side::Sell, 1, 100, 10); };
    const auto first = b.add(Side::Sell, 1, 101, 10);
    const auto second = b.add(Side::Sell, 2, 101, 10);
    const auto best = late_better();
    std::vector<Match> got;
    EXPECT_EQ(b.match(Side::Buy, 25, 101, [&](const Match& m) { got.push_back(m); }), 0);
    ASSERT_EQ(got.size(), 3u);
    EXPECT_EQ(got[0].order_id, best);
    EXPECT_EQ(got[1].order_id, first);
    EXPECT_EQ(got[2].order_id, second);
    EXPECT_EQ(got[2].qty, 5);  // partial fill leaves the rest resting
    EXPECT_EQ(b.depth(Side::Sell, 5).at(0).qty, 5);
}

TEST(Book, RespectsLimitAndReturnsRemainder) {
    OrderBook b;
    b.add(Side::Buy, 1, 99, 10);
    b.add(Side::Buy, 1, 98, 10);
    EXPECT_EQ(b.match(Side::Sell, 30, 99, [](const Match&) {}), 20);
    EXPECT_EQ(b.best(Side::Buy), 98);
}

TEST(Book, CancelAndQueuePosition) {
    OrderBook b;
    const auto a = b.add(Side::Buy, 1, 99, 30);
    b.add(Side::Buy, 0, 99, 10);
    EXPECT_EQ(b.depth(Side::Buy, 1)[0].ahead, 30);
    EXPECT_TRUE(b.cancel(Side::Buy, a));
    EXPECT_FALSE(b.cancel(Side::Buy, a));
    EXPECT_EQ(b.depth(Side::Buy, 1)[0].ahead, 0);
}

// ---- fees ------------------------------------------------------------------------------

TEST(Fees, BreakEvenMatchesDesignTable) {
    EXPECT_NEAR(breakeven_spread(scenario("nifty").fees, 25000), 14.139, 0.01);
    EXPECT_NEAR(breakeven_spread(scenario("midcap").fees, 600), 0.2129, 0.0005);
    EXPECT_EQ(breakeven_spread(scenario("practice").fees, 600), 0);
}

TEST(Fees, TaxOnlyOnSaleAndPerShareSupported) {
    const auto f = scenario("midcap").fees;
    EXPECT_EQ(fee_on_fill(f, true, 600, 100).tax, 0);
    EXPECT_NEAR(fee_on_fill(f, false, 600, 100).tax, 15.0, 1e-9);
    FeeSchedule us;
    us.per_share = 0.003;
    EXPECT_NEAR(fee_on_fill(us, true, 50, 100).total(), 0.3, 1e-12);
}

// ---- P&L ---------------------------------------------------------------------------------

TEST(Pnl, PartsAddUpToCashForEveryScenarioStrategyAndHorizon) {
    for (const auto& s : scenarios())
        for (const char* name : {"fixed", "skew", "as", "flow"})
            for (std::uint32_t seed = 1; seed <= 25; ++seed) {
                Session session(s, seed);
                const auto strat = make_strategy(name, tuned(name, s));
                while (!session.done()) session.step(strat.get());
                const double marked = session.equity();  // independent running cash account
                const Result r = session.finish();
                const double cash = marked - r.closing - r.closing_fee;
                for (int h : {0, 1, 30, kDefaultHorizon, 100000}) {
                    const auto a = attribute(r.fills, session.tape().mid, h, r.closing, r.closing_fee);
                    EXPECT_NEAR(a.net, cash, 1e-6 * std::max(1.0, r.traded_value * 1e-6));
                    double parts = 0;
                    for (const auto& b : a.by) parts += b.sum();
                    EXPECT_NEAR(parts, a.total.sum(), 1e-6);
                }
                EXPECT_NEAR(r.fees.total(), r.pnl.fees, 1e-6);
            }
}

TEST(Pnl, HandWorkedExample) {
    // Buy 10 at 99 with mid 100; mid drops to 98 after two steps and ends at 101.
    const std::vector<double> mid{100, 99, 98, 101};
    const std::vector<Fill> fills{{0, 10, 99, 100, 98, 1.5, Counterparty::Informed}};
    const auto a = attribute(fills, mid, 2, 4, 0.5);
    EXPECT_DOUBLE_EQ(a.total.spread, 10);
    EXPECT_DOUBLE_EQ(a.total.adverse, -20);
    EXPECT_DOUBLE_EQ(a.total.inventory, 30);
    EXPECT_DOUBLE_EQ(a.net, 14);
}

// ---- model ----------------------------------------------------------------------------------

TEST(Model, NoAdverseSelectionWithoutNews) {
    Scenario s = scenario("midcap");
    s.informed = 0;
    s.news_rate = 0;
    const auto b = batch(s, "fixed", StrategyParams{}, 1, 2000);
    EXPECT_LT(std::abs(b.adverse.mean), 3.5 * b.adverse.se);
    EXPECT_GT(b.spread.mean, 0);
}

TEST(Model, InformedFlowCostsMoreThanNoise) {
    const Scenario s = scenario("midcap");
    const auto b = batch(s, "fixed", StrategyParams{}, 1, 500);
    EXPECT_LT(b.adverse_informed.mean + 5 * b.adverse_informed.se, b.adverse_noise.mean);
}

TEST(Model, MidClosesTheGapAtTheStatedRate) {
    // One seeded news item, no price noise: the gap must halve every half-life.
    Scenario s = scenario("midcap");
    s.daily_vol = 0;
    s.news_rate = 0.0005;
    for (std::uint32_t seed = 1;; ++seed) {
        const Tape t = make_tape(s, seed);
        int first = -1, jumps = 0;
        for (int i = 1; i < s.steps; ++i)
            if (t.value[i] != t.value[i - 1]) { ++jumps; if (first < 0) first = i; }
        if (jumps != 1 || first + 200 > s.steps) continue;
        const double g0 = t.value[first] - t.mid[first];
        for (int k : {1, 60, 120}) {
            const double g = t.value[first + k] - t.mid[first + k];
            EXPECT_NEAR(g / g0, std::pow(0.5, k / s.news_half_life), 1e-9);
        }
        break;
    }
}

// Glosten and Milgrom (1985), one step: value is mu +/- delta, a share alpha of traders know it and
// the rest flip a coin. A dealer breaks even at half-spread alpha * delta.
TEST(Model, GlostenMilgromBreakEven) {
    pricer::Xoshiro256pp rng(7);
    const double delta = 1.0;
    for (double alpha : {0.1, 0.3, 0.6}) {
        const int n = 400000;
        double lost = 0, ss = 0;
        for (int i = 0; i < n; ++i) {
            const double v = rng.uniform() < 0.5 ? delta : -delta;
            const bool informed = rng.uniform() < alpha;
            const double coin = rng.uniform();
            const int trader = informed ? (v > 0 ? 1 : -1) : (coin < 0.5 ? 1 : -1);
            const std::vector<Fill> f{{0, -trader, 0.0, 0.0, v, 0, Counterparty::Noise}};
            const double x = -attribute(f, {0.0, v}, 1, 0, 0).total.adverse;  // half-spread needed
            lost += x;
            ss += x * x;
        }
        const double mean = lost / n, se = std::sqrt((ss / n - mean * mean) / n);
        EXPECT_NEAR(mean, alpha * delta, 4 * se);
    }
}

TEST(Model, SameTapeWhateverTheDeskDoes) {
    const Scenario s = scenario("midcap");
    Session a(s, 9), b(s, 9);
    StrategyParams wide;
    wide.width = 40;
    const auto x = make_strategy("fixed", StrategyParams{}), y = make_strategy("fixed", wide);
    while (!a.done()) { a.step(x.get()); b.step(y.get()); ASSERT_EQ(a.view().mid, b.view().mid); }
}

TEST(Session, InventoryLimitHolds) {
    Scenario s = scenario("results-day");
    s.arrival = 0.5;
    StrategyParams p;
    p.width = 2;
    p.units = 5;
    for (std::uint32_t seed = 1; seed < 40; ++seed)
        for (int q : run(s, seed, "fixed", p).inventory) ASSERT_LE(std::abs(q), s.max_units * s.unit);
}

TEST(Session, SkewReducesInventory) {
    const Scenario s = scenario("midcap");
    StrategyParams p;
    p.skew = 1.5;
    EXPECT_LT(batch(s, "skew", p, 1, 300).abs_inventory.mean, 0.8 * batch(s, "fixed", p, 1, 300).abs_inventory.mean);
}

TEST(Session, ReplayEqualsLivePlay) {
    const Scenario s = scenario("midcap");
    const std::vector<Command> cmds{{0, 8, 0, 1, false}, {300, 6, 2, 2, false}, {1500, 9, -3, 1, true}, {4000, 9, 0, 0, false}};
    Session live(s, 77);
    std::size_t next = 0;
    while (!live.done()) {
        if (next < cmds.size() && cmds[next].step == live.now() + 1) live.command(cmds[next++]);
        live.step();
    }
    const Result a = live.finish(), b = replay(s, 77, cmds);
    EXPECT_GT(a.fills.size(), 20u);
    EXPECT_EQ(a.checksum, b.checksum);
}

TEST(Session, FlattenGoesFlat) {
    const Scenario s = scenario("midcap");
    const Result r = replay(s, 5, {{0, 6, 0, 3, false}, {2000, 6, 0, 0, true}});
    EXPECT_EQ(r.inventory.back(), 0);
    EXPECT_EQ(r.closing, 0);
}

TEST(Session, UnknownNamesThrow) {
    EXPECT_THROW(scenario("nope"), std::invalid_argument);
    EXPECT_THROW(make_strategy("nope", {}), std::invalid_argument);
}
