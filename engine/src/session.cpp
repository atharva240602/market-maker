#include "mm/session.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>

#include "mm/detmath.hpp"

namespace mm {
namespace {
constexpr int kDesk = 0;
constexpr int kRivalLevels = 4;
constexpr double kFlowHalfLife = 40;
int idx(Side s) { return s == Side::Buy ? 0 : 1; }
}  // namespace

Session::Session(const Scenario& s, std::uint32_t seed) : scenario_(s), tape_(make_tape(s, seed)) {
    step_vol_ = s.spot * s.daily_vol * std::sqrt(s.minutes / market(s.market).session_minutes / s.steps);
    flow_decay_ = det_exp(-0.69314718055994530942 / kFlowHalfLife);
    equity_.reserve(s.steps);
    inventory_.reserve(s.steps);
}

PublicView Session::view() const {
    PublicView v;
    v.step = std::max(now_, 0);
    v.steps = scenario_.steps;
    v.mid = tape_.mid[v.step];
    v.tick = scenario_.tick;
    v.inventory = static_cast<double>(position_) / scenario_.unit;
    v.inventory_units = position_ / scenario_.unit;
    v.flow = flow_;
    v.step_vol = step_vol_;
    return v;
}

void Session::command(const Command& c) {
    manual_ = c;
    if (c.flatten) flatten_next_ = true;
}

std::optional<int> Session::desk_price(Side side) const {
    const Resting& r = desk_[idx(side)];
    return r.qty > 0 ? std::optional<int>(r.price) : std::nullopt;
}

void Session::step(Strategy* strategy) {
    if (done()) return;
    ++now_;
    flow_ *= flow_decay_;

    refresh_rivals();

    while (!pending_.empty() && pending_.front().due <= now_) {
        const Pending p = pending_.front();
        pending_.pop_front();
        place_desk(p.q, p.mid);
    }
    if (flatten_next_) { flatten(); flatten_next_ = false; }

    arrivals();

    // Decide on what is visible now; it reaches the book `latency` steps later.
    std::optional<Quote> q;
    if (strategy) q = strategy->quote(view());
    else if (manual_) {
        q = Quote{static_cast<double>(manual_->width - manual_->skew),
                  static_cast<double>(manual_->width + manual_->skew), manual_->units, manual_->units};
    }
    if (q) pending_.push_back({now_ + scenario_.latency, *q, tape_.mid[now_]});

    equity_.push_back(equity());
    inventory_.push_back(position_);
}

// Each rival keeps a ladder around the mid and re-centres it only every few steps, so rivals can
// be slow too. A re-centred order that crosses a stale quote trades with it first.
void Session::refresh_rivals() {
    const double tick = scenario_.tick, mid = tape_.mid[now_];
    for (int r = 0; r < 2; ++r) {
        Rival& rv = rivals_[r];
        if (now_ % scenario_.rival_refresh[r] != 0) continue;
        const double half = scenario_.spot * scenario_.rival_half[r];
        const int gap = std::max(1, static_cast<int>(half / tick / 3));
        const int target[2] = {static_cast<int>(std::floor((mid - half) / tick)),
                               static_cast<int>(std::ceil((mid + half) / tick))};
        for (Side side : {Side::Buy, Side::Sell})
            for (auto& o : rv.orders[idx(side)])
                if (o.qty > 0) {
                    // Unmoved orders keep their place in the queue.
                    const int level = static_cast<int>(&o - rv.orders[idx(side)].data());
                    const int want = target[idx(side)] + (side == Side::Buy ? -1 : 1) * level * gap;
                    if (o.price != want) { book_.cancel(side, o.id); o.qty = 0; }
                }
        for (Side side : {Side::Buy, Side::Sell}) {
            auto& orders = rv.orders[idx(side)];
            orders.resize(kRivalLevels);
            for (int l = 0; l < kRivalLevels; ++l) {
                if (orders[l].qty > 0) continue;
                const int price = target[idx(side)] + (side == Side::Buy ? -1 : 1) * l * gap;
                int qty = scenario_.rival_units * scenario_.unit * (l + 1);
                qty = book_.match(side, qty, price, [&](const Match& m) { on_match(m, side, Counterparty::Rival); });
                orders[l] = {0, price, qty};
                if (qty > 0) orders[l].id = book_.add(side, r + 1, price, qty);
            }
        }
    }
}

void Session::place_desk(const Quote& q, double mid) {
    const double tick = scenario_.tick;
    const int cap = scenario_.max_units * scenario_.unit;
    int bid = static_cast<int>(std::floor(mid / tick - q.bid_offset));
    int ask = static_cast<int>(std::ceil(mid / tick + q.ask_offset));
    if (ask <= bid) ask = bid + 1;
    int bid_qty = std::min(std::max(0, q.bid_units) * scenario_.unit, cap - position_);
    int ask_qty = std::min(std::max(0, q.ask_units) * scenario_.unit, cap + position_);

    // Pull both sides that move before re-posting, then stay passive: a quote that would trade
    // immediately is moved back to one tick behind the opposite best price.
    if (desk_[0].qty > 0 && (desk_[0].price != bid || bid_qty <= 0)) set_side(Side::Buy, 0, 0);
    if (desk_[1].qty > 0 && (desk_[1].price != ask || ask_qty <= 0)) set_side(Side::Sell, 0, 0);
    if (book_.has(Side::Sell)) bid = std::min(bid, book_.best(Side::Sell) - 1);
    if (bid_qty > 0) set_side(Side::Buy, bid, bid_qty);
    if (book_.has(Side::Buy)) ask = std::max(ask, book_.best(Side::Buy) + 1);
    if (ask_qty > 0) set_side(Side::Sell, ask, ask_qty);
}

// Same price and size keeps queue position; any change goes to the back.
void Session::set_side(Side side, int price, int qty) {
    Resting& r = desk_[idx(side)];
    if (r.qty > 0) {
        if (r.price == price && r.qty == qty) return;
        book_.cancel(side, r.id);
        r = {};
    }
    if (qty > 0) r = {book_.add(side, kDesk, price, qty), price, qty};
}

void Session::flatten() {
    if (position_ == 0) return;
    set_side(Side::Buy, 0, 0);
    set_side(Side::Sell, 0, 0);
    const Side side = position_ > 0 ? Side::Sell : Side::Buy;
    const int limit = side == Side::Buy ? std::numeric_limits<int>::max() : 0;
    book_.match(side, std::abs(position_), limit, [&](const Match& m) {
        record(side == Side::Buy ? m.qty : -m.qty, m.price * scenario_.tick, Counterparty::Taken);
        for (auto& o : rivals_[m.owner - 1].orders[idx(opposite(side))])
            if (o.id == m.order_id) o.qty -= m.qty;
    });
}

void Session::arrivals() {
    const Arrival& a = tape_.arrivals[now_];
    if (!a.present) return;
    const double tick = scenario_.tick, mid = tape_.mid[now_];
    Side side = a.side;
    double worst;
    if (a.informed) {
        // Trades only when the best price on offer is wrong in their favour.
        if (book_.has(Side::Sell) && book_.best(Side::Sell) * tick < a.estimate) side = Side::Buy;
        else if (book_.has(Side::Buy) && book_.best(Side::Buy) * tick > a.estimate) side = Side::Sell;
        else return;
        worst = a.estimate;
    } else {
        worst = side == Side::Buy ? mid + a.slack : mid - a.slack;
    }
    const int limit = static_cast<int>(side == Side::Buy ? std::floor(worst / tick) : std::ceil(worst / tick));
    const int qty = a.units * scenario_.unit;
    const auto who = a.informed ? Counterparty::Informed : Counterparty::Noise;
    const int left = book_.match(side, qty, limit, [&](const Match& m) { on_match(m, side, who); });
    if (left < qty) {
        ++market_trades_;
        const double units = static_cast<double>(qty - left) / scenario_.unit;
        flow_ += side == Side::Buy ? units : -units;
    }
}

void Session::on_match(const Match& m, Side aggressor, Counterparty who) {
    const Side resting = opposite(aggressor);
    if (m.owner == kDesk) {
        desk_[idx(resting)].qty -= m.qty;
        record(resting == Side::Buy ? m.qty : -m.qty, m.price * scenario_.tick, who);
        return;
    }
    for (auto& o : rivals_[m.owner - 1].orders[idx(resting)])
        if (o.id == m.order_id) o.qty -= m.qty;
}

void Session::record(int signed_qty, double price, Counterparty who) {
    const double qty = std::abs(signed_qty);
    const FeeBreakdown fee = fee_on_fill(scenario_.fees, signed_qty > 0, price, qty);
    fees_ += fee;
    cash_ -= signed_qty * price + fee.total();
    position_ += signed_qty;
    traded_ += qty * price;
    fills_.push_back({now_, signed_qty, price, tape_.mid[now_], tape_.value[now_], fee.total(), who});
}

Result Session::finish() {
    while (!done()) step();
    Result r;
    // Close out at the tighter rival's quote.
    if (position_ != 0) {
        const double half = scenario_.spot * scenario_.rival_half[0], mid = tape_.mid[now_];
        const bool buy = position_ < 0;
        const double price = buy ? mid + half : mid - half;
        const FeeBreakdown fee = fee_on_fill(scenario_.fees, buy, price, std::abs(position_));
        r.closing = std::abs(position_) * half;
        r.closing_fee = fee.total();
        fees_ += fee;
        traded_ += std::abs(position_) * price;
    }
    r.fills = fills_;
    r.fees = fees_;
    r.traded_value = traded_;
    r.market_trades = market_trades_;
    r.equity = equity_;
    r.inventory = inventory_;
    r.pnl = attribute(fills_, tape_.mid, kDefaultHorizon, r.closing, r.closing_fee);
    r.equity.back() = r.pnl.net;

    double peak = 0, held = 0;
    for (std::size_t i = 0; i < r.equity.size(); ++i) {
        peak = std::max(peak, r.equity[i]);
        r.max_drawdown = std::max(r.max_drawdown, peak - r.equity[i]);
        held += std::abs(r.inventory[i]);
    }
    r.mean_abs_inventory = held / r.inventory.size() / scenario_.unit;

    std::uint32_t h = 2166136261u;  // FNV-1a
    const auto mix = [&](double x) {
        unsigned char b[8];
        std::memcpy(b, &x, 8);
        for (unsigned char c : b) h = (h ^ c) * 16777619u;
    };
    for (const Fill& f : r.fills) { mix(f.step); mix(f.qty); mix(f.price); mix(f.mid); }
    mix(r.pnl.net);
    r.checksum = h;
    return r;
}

Result run(const Scenario& s, std::uint32_t seed, const std::string& strategy, const StrategyParams& p) {
    Session session(s, seed);
    const auto strat = make_strategy(strategy, p);
    while (!session.done()) session.step(strat.get());
    return session.finish();
}

Result replay(const Scenario& s, std::uint32_t seed, const std::vector<Command>& commands) {
    Session session(s, seed);
    std::size_t next = 0;
    while (!session.done()) {
        // A command stamped with step t is applied before step t runs.
        while (next < commands.size() && commands[next].step <= session.now() + 1) session.command(commands[next++]);
        session.step();
    }
    return session.finish();
}

BatchResult batch(const Scenario& s, const std::string& strategy, const StrategyParams& p,
                  std::uint32_t first_seed, int sessions) {
    BatchResult b;
    b.sessions = sessions;
    std::vector<double> col[10];
    int wins = 0;
    for (int i = 0; i < sessions; ++i) {
        const Result r = run(s, first_seed + i, strategy, p);
        const auto& a = r.pnl;
        const auto per_fill = [](const Buckets& x) { return x.fills ? x.adverse / x.fills : 0.0; };
        const double v[10] = {a.net, a.total.spread, a.total.adverse, a.total.inventory, a.closing, a.fees,
                              static_cast<double>(r.fills.size()), r.mean_abs_inventory,
                              per_fill(a.by[0]), per_fill(a.by[1])};
        for (int j = 0; j < 10; ++j) col[j].push_back(v[j]);
        wins += a.net > 0;
    }
    const auto stat = [&](const std::vector<double>& x) {
        double m = 0, ss = 0;
        for (double v : x) m += v;
        m /= x.size();
        for (double v : x) ss += (v - m) * (v - m);
        return Stat{m, x.size() > 1 ? std::sqrt(ss / (x.size() - 1) / x.size()) : 0.0};
    };
    Stat* out[10] = {&b.net, &b.spread, &b.adverse, &b.inventory, &b.closing, &b.fees,
                     &b.fills, &b.abs_inventory, &b.adverse_noise, &b.adverse_informed};
    for (int j = 0; j < 10; ++j) *out[j] = stat(col[j]);
    b.win_rate = static_cast<double>(wins) / sessions;
    b.net_sd = b.net.se * std::sqrt(static_cast<double>(sessions));
    b.nets = std::move(col[0]);
    return b;
}

}  // namespace mm
