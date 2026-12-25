// Batch runner: compares strategies over many simulated sessions and tunes their parameters.
//   mm_cli compare [scenario] [sessions] [first_seed]
//   mm_cli tune    [scenario] [sessions]
//   mm_cli bench
//   mm_cli golden
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>
#include <vector>

#include "mm/session.hpp"

using namespace mm;

static void golden() {
    const std::vector<Command> cmds{{10, 9, 0, 1, false}, {900, 12, 3, 2, false}, {2000, 7, -4, 1, false},
                                    {2500, 8, 0, 1, true}, {3500, 10, 0, 0, false}, {4000, 6, 1, 3, false}};
    for (const auto& s : scenarios()) {
        const Result r = replay(s, 20261225u, cmds);
        std::printf("%s replay %u %d\n", s.id.c_str(), r.checksum, static_cast<int>(r.fills.size()));
        for (const char* n : {"fixed", "skew", "as", "flow"}) {
            const Result b = run(s, 20261225u, n, tuned(n, s));
            std::printf("%s %s %u %d\n", s.id.c_str(), n, b.checksum, static_cast<int>(b.fills.size()));
        }
    }
}

int main(int argc, char** argv) {
    const std::string mode = argc > 1 ? argv[1] : "compare";
    const Scenario s = scenario(argc > 2 ? argv[2] : "midcap");
    const int n = argc > 3 ? std::atoi(argv[3]) : 1000;
    const std::uint32_t seed = argc > 4 ? std::atoi(argv[4]) : 1000000;

    if (mode == "golden") { golden(); return 0; }
    if (mode == "bench") {
        const auto t0 = std::chrono::steady_clock::now();
        batch(s, "flow", tuned("flow", s), seed, n);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        std::printf("%d sessions, %.3f ms each, %.1f M steps/s on one thread\n", n, ms / n, n * s.steps / ms / 1000);
        return 0;
    }
    if (mode == "compare") {
        std::printf("%s, %d sessions from seed %u\n", s.name.c_str(), n, seed);
        std::printf("%-6s %16s %8s %8s %8s %8s %8s %6s %6s %5s\n", "", "net (s.e.)", "spread", "adverse", "invent",
                    "closing", "fees", "fills", "|inv|", "win%");
        for (const char* name : {"fixed", "skew", "as", "flow"}) {
            const auto b = batch(s, name, tuned(name, s), seed, n);
            std::printf("%-6s %8.0f (%5.0f) %8.0f %8.0f %8.0f %8.0f %8.0f %6.1f %6.2f %5.1f   sd %.0f  adv/fill noise %.1f informed %.1f\n",
                        name, b.net.mean, b.net.se, b.spread.mean, b.adverse.mean, b.inventory.mean, -b.closing.mean,
                        -b.fees.mean, b.fills.mean, b.abs_inventory.mean, 100 * b.win_rate, b.net_sd,
                        b.adverse_noise.mean, b.adverse_informed.mean);
        }
        return 0;
    }
    if (mode == "tune") {
        struct Job { std::string name; StrategyParams p; double score = 0, net = 0; };
        std::vector<Job> jobs;
        const double base = s.spot * s.rival_half[0] / s.tick;  // tightest rival half-spread in ticks
        const double value_scale = s.spot * s.spot * s.daily_vol * s.daily_vol * s.minutes / 375;
        for (double w : {0.55, 0.7, 0.85, 1.0, 1.15, 1.3, 1.6}) {
            StrategyParams p;
            p.width = w * base;
            // "fixed" is the untuned baseline: it matches the tightest rival. "skew" and "as" are capped
            // near that width; left free, they do best by quoting so wide that they hardly trade.
            const bool competitive = w <= 1.15;
            if (w == 1.0) jobs.push_back({"fixed", p});
            for (double k : {0.03, 0.06, 0.12, 0.25}) {
                p.skew = k * base; p.lean = p.widen = 0;
                if (competitive) jobs.push_back({"skew", p});
                for (double l : {0.1, 0.2, 0.3, 0.45, 0.6})
                    for (double wd : {0.0, 0.08, 0.16}) { p.lean = l * base; p.widen = wd * base; jobs.push_back({"flow", p}); }
            }
            if (competitive) for (double g : {0.05, 0.1, 0.2, 0.4, 0.8}) {
                StrategyParams q;
                q.gamma = g * base * s.tick / value_scale;
                q.k = 1.0 / (w * base * s.tick);
                jobs.push_back({"as", q});
            }
        }
        // Charges make NIFTY futures unprofitable at any competitive width, so tuning on net P&L would
        // only teach the bot not to trade. Tune it before charges and let the result show the cost.
        const bool before_fees = s.id == "nifty";
        std::vector<std::thread> pool;
        const unsigned hw = std::max(1u, std::thread::hardware_concurrency());
        for (unsigned t = 0; t < hw; ++t)
            pool.emplace_back([&, t] {
                for (std::size_t i = t; i < jobs.size(); i += hw) {
                    const auto b = batch(s, jobs[i].name, jobs[i].p, 1, n);
                    jobs[i].net = b.net.mean + (before_fees ? b.fees.mean : 0);
                    jobs[i].score = jobs[i].net - 0.1 * b.net_sd;  // prefer steadier results when close
                }
            });
        for (auto& th : pool) th.join();
        for (const char* name : {"fixed", "skew", "as", "flow"}) {
            const Job* best = nullptr;
            for (const auto& j : jobs) if (j.name == name && (!best || j.score > best->score)) best = &j;
            std::printf("%-6s net %8.0f  width %.2f skew %.3f lean %.3f widen %.3f gamma %.8f k %.5f\n", name, best->net,
                        best->p.width, best->p.skew, best->p.lean, best->p.widen, best->p.gamma, best->p.k);
        }
    }
}
