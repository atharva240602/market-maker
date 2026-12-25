#include "mm/pnl.hpp"

#include <algorithm>

namespace mm {

Attribution attribute(const std::vector<Fill>& fills, const std::vector<double>& mid, int horizon,
                      double closing, double closing_fee) {
    Attribution a;
    a.horizon = horizon;
    a.closing = closing;
    a.fees = closing_fee;
    const int last = static_cast<int>(mid.size()) - 1;
    for (const Fill& f : fills) {
        const double after = mid[std::min(f.step + horizon, last)];
        const double spread = f.qty * (f.mid - f.price);
        const double adverse = f.qty * (after - f.mid);
        const double inventory = f.qty * (mid[last] - after);
        for (Buckets* b : {&a.total, &a.by[static_cast<int>(f.who)]}) {
            b->spread += spread;
            b->adverse += adverse;
            b->inventory += inventory;
            ++b->fills;
        }
        a.fees += f.fee;
    }
    a.net = a.total.sum() - a.closing - a.fees;
    return a;
}

}  // namespace mm
