#pragma once

#include <cstdint>
#include <algorithm>
#include <vector>

namespace mm {

enum class Side : std::uint8_t { Buy, Sell };
inline Side opposite(Side s) { return s == Side::Buy ? Side::Sell : Side::Buy; }

// Owners: 0 is the desk (you or the bot), 1 and up are competing market makers.
struct Order {
    std::uint32_t id;
    int owner;
    int price;  // in ticks
    int qty;
};

struct Match {
    std::uint32_t order_id;
    int owner;   // of the resting order
    int price;   // in ticks
    int qty;
};

struct Level {
    int price;
    int qty;
    int desk_qty;
    int ahead;   // quantity queued in front of the desk's order at this level
};

// Limit order book with price-time priority. Prices are whole numbers of ticks.
// Each side is one array sorted worst to best, oldest last within a price, so the next order to
// trade is always at the back. With a few dozen orders this is far faster than a tree of queues.
class OrderBook {
public:
    // Rests an order at the back of its price level. The caller must match it first if it crosses.
    std::uint32_t add(Side side, int owner, int price, int qty);
    bool cancel(Side side, std::uint32_t id);

    // Trades an incoming order against the other side, best price first and oldest order first,
    // down to `limit`. Returns the quantity left over.
    template <class OnFill>
    int match(Side side, int qty, int limit, OnFill on_fill) {
        auto& book = side == Side::Buy ? asks_ : bids_;
        while (qty > 0 && !book.empty()) {
            Order& o = book.back();
            if (side == Side::Buy ? o.price > limit : o.price < limit) break;
            const int traded = std::min(qty, o.qty);
            const Match m{o.id, o.owner, o.price, traded};
            qty -= traded;
            o.qty -= traded;
            if (o.qty == 0) book.pop_back();
            on_fill(m);
        }
        return qty;
    }

    bool has(Side side) const { return !orders(side).empty(); }
    int best(Side side) const { return orders(side).back().price; }
    std::vector<Level> depth(Side side, int levels) const;

private:
    const std::vector<Order>& orders(Side side) const { return side == Side::Buy ? bids_ : asks_; }
    std::vector<Order> bids_, asks_;
    std::uint32_t next_id_ = 1;
};

}  // namespace mm
