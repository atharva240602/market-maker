// Embind layer for the simulator. The browser and the server load this same module.
#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <string>
#include <vector>

#include "mm/session.hpp"

using emscripten::val;
using namespace mm;

namespace {

template <class T>
val f64(const std::vector<T>& v) {
    std::vector<double> d(v.begin(), v.end());
    return val::global("Float64Array").new_(emscripten::typed_memory_view(d.size(), d.data())).template call<val>("slice");
}

template <class F>
val guarded(F f) {
    try { return f(); }
    catch (const std::exception& e) {
        val out = val::object();
        out.set("error", std::string(e.what()));
        return out;
    }
}

double num(const val& o, const char* key, double fallback) {
    const val v = o[key];
    return v.isNumber() ? v.as<double>() : fallback;
}

val fees_js(const FeeSchedule& f) {
    val o = val::object();
    o.set("taxBuy", f.tax_buy); o.set("taxSell", f.tax_sell); o.set("exchange", f.exchange);
    o.set("regulator", f.regulator); o.set("stampBuy", f.stamp_buy); o.set("gst", f.gst);
    return o;
}

val scenarios_js() {
    val out = val::array();
    for (const auto& s : scenarios()) {
        const auto& m = market(s.market);
        val o = val::object(), mk = val::object();
        mk.set("id", m.id); mk.set("name", m.name); mk.set("currency", m.currency); mk.set("symbol", m.symbol);
        mk.set("locale", m.locale); mk.set("exchange", m.exchange); mk.set("taxName", m.tax_name);
        mk.set("feesAsOf", m.fees_as_of); mk.set("sessionMinutes", m.session_minutes);
        mk.set("tradingDays", m.trading_days);
        o.set("market", mk);
        o.set("id", s.id); o.set("name", s.name); o.set("blurb", s.blurb); o.set("ranked", s.ranked);
        o.set("spot", s.spot); o.set("tick", s.tick); o.set("unit", s.unit); o.set("maxUnits", s.max_units);
        o.set("steps", s.steps); o.set("minutes", s.minutes); o.set("latency", s.latency);
        o.set("dailyVol", s.daily_vol); o.set("newsRate", s.news_rate); o.set("newsHalfLife", s.news_half_life);
        o.set("arrival", s.arrival); o.set("informed", s.informed);
        o.set("rivalHalfTicks", s.spot * s.rival_half[0] / s.tick);
        o.set("breakeven", breakeven_spread(s.fees, s.spot));
        o.set("fees", fees_js(s.fees));
        out.call<void>("push", o);
    }
    return out;
}

// Unranked play and the Lab may change these; ranked rounds always use the scenario as is.
Scenario configured(const std::string& id, const val& o) {
    Scenario s = scenario(id);
    if (o.isUndefined() || o.isNull()) return s;
    s.informed = std::clamp(num(o, "informed", s.informed), 0.0, 1.0);
    s.daily_vol = std::clamp(num(o, "dailyVol", s.daily_vol), 0.0, 0.2);
    s.news_half_life = std::clamp(num(o, "newsHalfLife", s.news_half_life), 1.0, 2000.0);
    s.news_rate = std::clamp(num(o, "newsRate", s.news_rate), 0.0, 0.5);
    s.spot = std::clamp(num(o, "spot", s.spot), 10.0, 1e6);
    if (num(o, "noFees", 0) > 0) s.fees = FeeSchedule{};
    return s;
}

StrategyParams params(const std::string& strategy, const Scenario& s, const val& o) {
    StrategyParams p = tuned(strategy, s);
    if (o.isUndefined() || o.isNull()) return p;
    p.width = num(o, "width", p.width); p.skew = num(o, "skew", p.skew);
    p.gamma = num(o, "gamma", p.gamma); p.k = num(o, "k", p.k);
    p.lean = num(o, "lean", p.lean); p.widen = num(o, "widen", p.widen);
    p.units = std::clamp(static_cast<int>(num(o, "units", p.units)), 0, 5);
    return p;
}

val bucket_js(const Buckets& b) {
    val o = val::object();
    o.set("spread", b.spread); o.set("adverse", b.adverse); o.set("inventory", b.inventory); o.set("fills", b.fills);
    return o;
}

val attribution_js(const Attribution& a) {
    val o = val::object(), by = val::array();
    for (const auto& b : a.by) by.call<void>("push", bucket_js(b));
    o.set("horizon", a.horizon); o.set("total", bucket_js(a.total)); o.set("by", by);
    o.set("closing", a.closing); o.set("fees", a.fees); o.set("net", a.net);
    return o;
}

const char* kWho[] = {"noise", "informed", "rival", "taken"};

val fill_js(const Fill& f, bool reveal) {
    val o = val::object();
    o.set("step", f.step); o.set("qty", f.qty); o.set("price", f.price); o.set("mid", f.mid); o.set("fee", f.fee);
    if (reveal) { o.set("value", f.value); o.set("who", std::string(kWho[static_cast<int>(f.who)])); }
    return o;
}

val summary_js(const Result& r) {
    val o = val::object(), fees = val::object();
    o.set("pnl", attribution_js(r.pnl));
    fees.set("tax", r.fees.tax); fees.set("exchange", r.fees.exchange); fees.set("regulator", r.fees.regulator);
    fees.set("stamp", r.fees.stamp); fees.set("gst", r.fees.gst);
    o.set("fees", fees);
    o.set("tradedValue", r.traded_value); o.set("maxDrawdown", r.max_drawdown);
    o.set("meanAbsInventory", r.mean_abs_inventory); o.set("marketTrades", r.market_trades);
    o.set("fillCount", static_cast<int>(r.fills.size())); o.set("checksum", static_cast<double>(r.checksum));
    return o;
}

val result_js(const Result& r, const Tape& t) {
    val o = summary_js(r), fills = val::array(), curve = val::array();
    for (const auto& f : r.fills) fills.call<void>("push", fill_js(f, true));
    for (int h : {0, 10, 25, 50, 80, 120, 180, 260, 400, 600})
        curve.call<void>("push", attribution_js(attribute(r.fills, t.mid, h, r.closing, r.closing_fee)));
    o.set("fills", fills); o.set("byHorizon", curve);
    o.set("equity", f64(r.equity)); o.set("inventory", f64(r.inventory));
    o.set("mid", f64(t.mid)); o.set("value", f64(t.value));
    return o;
}

std::vector<Command> commands(const val& list) {
    std::vector<Command> out;
    const int n = list["length"].as<int>();
    for (int i = 0; i < n; ++i) {
        const val c = list[i];
        out.push_back({c["step"].as<int>(), c["width"].as<int>(), c["skew"].as<int>(), c["units"].as<int>(),
                       c["flatten"].as<bool>()});
    }
    return out;
}

val replay_js(const std::string& id, double seed, const val& cmds, const val& overrides, bool full) {
    return guarded([&] {
        const Scenario s = configured(id, overrides);
        const Result r = replay(s, static_cast<std::uint32_t>(seed), commands(cmds));
        return full ? result_js(r, make_tape(s, static_cast<std::uint32_t>(seed))) : summary_js(r);
    });
}

val run_js(const std::string& id, double seed, const std::string& strategy, const val& strategy_params,
           const val& overrides, bool full) {
    return guarded([&] {
        const Scenario s = configured(id, overrides);
        const Result r = run(s, static_cast<std::uint32_t>(seed), strategy, params(strategy, s, strategy_params));
        return full ? result_js(r, make_tape(s, static_cast<std::uint32_t>(seed))) : summary_js(r);
    });
}

val batch_js(const std::string& id, const std::string& strategy, const val& strategy_params, const val& overrides,
             double first_seed, int sessions) {
    return guarded([&] {
        const Scenario s = configured(id, overrides);
        const auto b = batch(s, strategy, params(strategy, s, strategy_params),
                             static_cast<std::uint32_t>(first_seed), std::clamp(sessions, 1, 5000));
        val o = val::object();
        const auto put = [&](const char* k, const Stat& x) {
            val v = val::object();
            v.set("mean", x.mean); v.set("se", x.se);
            o.set(k, v);
        };
        put("net", b.net); put("spread", b.spread); put("adverse", b.adverse); put("inventory", b.inventory);
        put("closing", b.closing); put("fees", b.fees); put("fills", b.fills); put("absInventory", b.abs_inventory);
        o.set("sessions", b.sessions); o.set("winRate", b.win_rate); o.set("netSd", b.net_sd);
        o.set("nets", f64(b.nets));
        return o;
    });
}

val tuned_js(const std::string& id, const std::string& strategy) {
    return guarded([&] {
        const auto p = tuned(strategy, scenario(id));
        val o = val::object();
        o.set("width", p.width); o.set("skew", p.skew); o.set("gamma", p.gamma); o.set("k", p.k);
        o.set("lean", p.lean); o.set("widen", p.widen); o.set("units", p.units);
        return o;
    });
}

// A round being played. Hidden information (true value, who traded) is not reachable from here.
class Game {
public:
    Game(const std::string& id, double seed, val overrides)
        : session_(configured(id, overrides), static_cast<std::uint32_t>(seed)) {}

    void command(int width, int skew, int units, bool flatten) {
        session_.command({session_.now() + 1, width, skew, units, flatten});
    }
    void advance(int steps) { for (int i = 0; i < steps && !session_.done(); ++i) session_.step(); }
    bool done() const { return session_.done(); }
    int step() const { return session_.now(); }

    val state() const {
        const auto v = session_.view();
        val o = val::object();
        o.set("step", v.step); o.set("mid", v.mid); o.set("flow", v.flow);
        o.set("position", session_.position()); o.set("equity", session_.now() < 0 ? 0.0 : session_.equity());
        o.set("fees", session_.fees()); o.set("fills", static_cast<int>(session_.fills().size()));
        const auto bid = session_.desk_price(Side::Buy), ask = session_.desk_price(Side::Sell);
        if (bid) o.set("bid", *bid * v.tick);
        if (ask) o.set("ask", *ask * v.tick);
        o.set("bids", levels(Side::Buy)); o.set("asks", levels(Side::Sell));
        return o;
    }
    val mids(int from) const {
        const auto& m = session_.tape().mid;
        const int end = std::max(0, session_.now() + 1);
        return f64(std::vector<double>(m.begin() + std::clamp(from, 0, end), m.begin() + end));
    }
    val fills(int from) const {
        val out = val::array();
        for (std::size_t i = std::max(0, from); i < session_.fills().size(); ++i)
            out.call<void>("push", fill_js(session_.fills()[i], false));
        return out;
    }

private:
    val levels(Side side) const {
        val out = val::array();
        for (const auto& l : session_.book().depth(side, 6)) {
            val o = val::object();
            o.set("price", l.price * session_.scenario().tick); o.set("qty", l.qty);
            o.set("mine", l.desk_qty); o.set("ahead", l.ahead);
            out.call<void>("push", o);
        }
        return out;
    }
    Session session_;
};

}  // namespace

EMSCRIPTEN_BINDINGS(mm_module) {
    emscripten::function("scenarios", &scenarios_js);
    emscripten::function("replay", &replay_js);
    emscripten::function("runStrategy", &run_js);
    emscripten::function("batch", &batch_js);
    emscripten::function("tunedParams", &tuned_js);
    emscripten::class_<Game>("Game")
        .constructor<std::string, double, val>()
        .function("command", &Game::command)
        .function("advance", &Game::advance)
        .function("done", &Game::done)
        .function("step", &Game::step)
        .function("state", &Game::state)
        .function("mids", &Game::mids)
        .function("fills", &Game::fills);
}
