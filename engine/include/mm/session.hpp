#pragma once

#include <deque>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "mm/book.hpp"
#include "mm/market.hpp"
#include "mm/pnl.hpp"
#include "mm/tape.hpp"

namespace mm {

// A desk's instruction: distances from the public mid, in ticks, and size in units.
struct Quote {
    double bid_offset = 0, ask_offset = 0;
    int bid_units = 0, ask_units = 0;
};

// All a desk may see. The true value and trader types are deliberately missing.
struct PublicView {
    int step = 0, steps = 0;
    double mid = 0;
    double tick = 0;
    int inventory_units = 0;   // rounded toward zero
    double inventory = 0;      // exact, in units
    double flow = 0;           // recent buying minus selling by all traders, in units, decaying
    double step_vol = 0;       // price noise per step, in currency
};

class Strategy {
public:
    virtual ~Strategy() = default;
    virtual Quote quote(const PublicView& v) = 0;
};

struct StrategyParams {
    double width = 8;     // half-spread, ticks
    double skew = 0;      // ticks of shift per unit of inventory
    double gamma = 0.002; // Avellaneda-Stoikov risk aversion
    double k = 3.0;       // Avellaneda-Stoikov fill decay, per unit of currency
    double lean = 0;      // ticks of shift per unit of net flow
    double widen = 0;     // ticks of extra half-spread per unit of |net flow|
    int units = 1;
};

// "fixed", "skew", "as" or "flow".
std::unique_ptr<Strategy> make_strategy(const std::string& name, const StrategyParams& p);
// Defaults tuned on training seeds by `mm_cli tune`.
StrategyParams tuned(const std::string& strategy, const Scenario& s);

// One player instruction. The list of these plus the seed fully determines a round.
struct Command {
    int step = 0;
    int width = 0;    // half-spread in ticks
    int skew = 0;     // shift of both quotes in ticks
    int units = 0;    // 0 pulls the quotes
    bool flatten = false;
};

struct Result {
    std::vector<Fill> fills;
    std::vector<double> equity;     // net P&L marked to mid, per step
    std::vector<int> inventory;     // in shares, per step
    Attribution pnl;                // at the default horizon
    FeeBreakdown fees;
    double traded_value = 0;
    double max_drawdown = 0;
    double mean_abs_inventory = 0;  // in units
    int market_trades = 0;          // trades by arriving traders, whoever filled them
    double closing = 0, closing_fee = 0;
    std::uint32_t checksum = 0;     // identifies the result bit for bit
};

inline constexpr int kDefaultHorizon = 120;  // steps; two news half-lives

class Session {
public:
    Session(const Scenario& s, std::uint32_t seed);

    // Manual control, used by the game and by replays.
    void command(const Command& c);
    // Advances one step. With a strategy, asks it for a quote first.
    void step(Strategy* strategy = nullptr);
    bool done() const { return now_ + 1 >= scenario_.steps; }
    Result finish();

    PublicView view() const;
    int now() const { return now_; }
    const Scenario& scenario() const { return scenario_; }
    const OrderBook& book() const { return book_; }
    const std::vector<Fill>& fills() const { return fills_; }
    const Tape& tape() const { return tape_; }
    double cash() const { return cash_; }
    double fees() const { return fees_.total(); }
    int position() const { return position_; }
    double equity() const { return cash_ + position_ * tape_.mid[now_]; }  // cash is net of fees
    // Live desk quote in ticks, if resting.
    std::optional<int> desk_price(Side side) const;

private:
    struct Resting { std::uint32_t id = 0; int price = 0; int qty = 0; };
    struct Pending { int due; Quote q; double mid; };
    struct Rival { std::vector<Resting> orders[2]; int centre = 0; bool live = false; };

    void refresh_rivals();
    void place_desk(const Quote& q, double mid);
    void set_side(Side side, int price, int qty);
    void flatten();
    void arrivals();
    void on_match(const Match& m, Side aggressor, Counterparty who);
    void record(int signed_qty, double price, Counterparty who);

    Scenario scenario_;
    Tape tape_;
    OrderBook book_;
    Rival rivals_[2];
    Resting desk_[2];
    std::deque<Pending> pending_;
    std::optional<Command> manual_;
    bool flatten_next_ = false;
    int now_ = -1;
    int position_ = 0;
    double cash_ = 0, flow_ = 0, traded_ = 0, step_vol_ = 0, flow_decay_ = 0;
    int market_trades_ = 0;
    FeeBreakdown fees_;
    std::vector<Fill> fills_;
    std::vector<double> equity_;
    std::vector<int> inventory_;
};

Result run(const Scenario& s, std::uint32_t seed, const std::string& strategy, const StrategyParams& p);
Result replay(const Scenario& s, std::uint32_t seed, const std::vector<Command>& commands);

struct Stat { double mean = 0, se = 0; };
struct BatchResult {
    int sessions = 0;
    Stat net, spread, adverse, inventory, closing, fees, fills, abs_inventory;
    Stat adverse_noise, adverse_informed;  // per fill
    double win_rate = 0, net_sd = 0;
    std::vector<double> nets;
};
BatchResult batch(const Scenario& s, const std::string& strategy, const StrategyParams& p,
                  std::uint32_t first_seed, int sessions);

}  // namespace mm
