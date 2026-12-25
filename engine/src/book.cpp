#include "mm/book.hpp"

#include <stdexcept>

namespace mm {

std::uint32_t OrderBook::add(Side side, int owner, int price, int qty) {
    if (qty <= 0) throw std::invalid_argument("order quantity must be positive");
    auto& book = side == Side::Buy ? bids_ : asks_;
    // Goes in front of every order that should trade before it: better prices and equal ones.
    const auto pos = std::find_if(book.begin(), book.end(), [&](const Order& o) {
        return side == Side::Buy ? o.price >= price : o.price <= price;
    });
    const std::uint32_t id = next_id_++;
    book.insert(pos, Order{id, owner, price, qty});
    return id;
}

bool OrderBook::cancel(Side side, std::uint32_t id) {
    auto& book = side == Side::Buy ? bids_ : asks_;
    const auto it = std::find_if(book.begin(), book.end(), [&](const Order& o) { return o.id == id; });
    if (it == book.end()) return false;
    book.erase(it);
    return true;
}

std::vector<Level> OrderBook::depth(Side side, int levels) const {
    std::vector<Level> out;
    const auto& book = orders(side);
    for (auto o = book.rbegin(); o != book.rend(); ++o) {
        if (out.empty() || out.back().price != o->price) {
            if (static_cast<int>(out.size()) == levels) break;
            out.push_back({o->price, 0, 0, 0});
        }
        Level& l = out.back();
        if (o->owner == 0) {
            l.ahead = l.qty;
            l.desk_qty += o->qty;
        }
        l.qty += o->qty;
    }
    return out;
}

}  // namespace mm
