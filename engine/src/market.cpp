#include "mm/market.hpp"

#include <stdexcept>

namespace mm {

FeeBreakdown& FeeBreakdown::operator+=(const FeeBreakdown& o) {
    tax += o.tax; exchange += o.exchange; regulator += o.regulator; stamp += o.stamp; gst += o.gst;
    return *this;
}

FeeBreakdown fee_on_fill(const FeeSchedule& f, bool buy, double price, double qty) {
    const double value = price * qty;
    FeeBreakdown b;
    b.tax = value * (buy ? f.tax_buy : f.tax_sell);
    b.exchange = value * f.exchange + qty * f.per_share;
    b.regulator = value * f.regulator + (buy ? 0.0 : qty * f.per_share_sell);
    b.stamp = buy ? value * f.stamp_buy : 0.0;
    b.gst = f.gst * (b.exchange + b.regulator);
    return b;
}

double breakeven_spread(const FeeSchedule& f, double price) {
    return fee_on_fill(f, true, price, 1).total() + fee_on_fill(f, false, price, 1).total();
}

const MarketProfile& market(const std::string& id) {
    static const MarketProfile india{"IN", "India", "INR", "\u20B9", "en-IN", "NSE", "STT", "2026-04-01", 375, 250};
    if (id == india.id) return india;
    throw std::invalid_argument("unknown market: " + id);
}

namespace {

// Rates from 1 April 2026. Sources are listed in DESIGN.md.
FeeSchedule nse_intraday() {
    FeeSchedule f;
    f.tax_sell = 0.00025;
    f.exchange = 0.0000307;
    f.regulator = 0.000001;
    f.stamp_buy = 0.00003;
    f.gst = 0.18;
    return f;
}
FeeSchedule nse_futures() {
    FeeSchedule f = nse_intraday();
    f.tax_sell = 0.0005;
    f.exchange = 0.0000183;
    f.stamp_buy = 0.00002;
    return f;
}

std::vector<Scenario> build() {
    std::vector<Scenario> v;

    Scenario mid;
    mid.id = "midcap";
    mid.name = "Mid-cap share";
    mid.blurb = "A made-up \u20B9600 share, traded intraday with real NSE tick size and charges. Its spread can pay for its costs.";
    mid.fees = nse_intraday();
    v.push_back(mid);

    Scenario news = mid;
    news.id = "results-day";
    news.name = "Results day";
    news.blurb = "The same share on earnings day: more news, and more traders who already know it.";
    news.daily_vol = 0.018;
    news.news_rate = 0.02;
    news.news_size = 0.0024;
    news.informed = 0.45;
    news.rival_half[0] = 0.0010;
    news.rival_half[1] = 0.0013;
    news.slack_min = 0.0005;
    news.slack_mean = 0.0009;
    v.push_back(news);

    Scenario fut = mid;
    fut.id = "nifty";
    fut.name = "NIFTY futures";
    fut.blurb = "Fifteen minutes of index futures. The spread is tight and STT is charged on every sale, so see how far you get.";
    fut.fees = nse_futures();
    fut.spot = 25000;
    fut.tick = 0.10;
    fut.unit = 65;
    fut.minutes = 15;
    fut.daily_vol = 0.009;
    fut.news_size = 0.00012;
    fut.informed_noise = 0.00001;
    fut.slack_min = 0.00003;
    fut.slack_mean = 0.00005;
    fut.rival_half[0] = 0.00006;
    fut.rival_half[1] = 0.00008;
    v.push_back(fut);

    Scenario practice = mid;
    practice.id = "practice";
    practice.name = "Practice, no charges";
    practice.blurb = "The mid-cap share without taxes or fees and with fewer informed traders. Good for learning the controls.";
    practice.fees = FeeSchedule{};
    practice.informed = 0.15;
    practice.ranked = false;
    v.push_back(practice);
    return v;
}

}  // namespace

const std::vector<Scenario>& scenarios() {
    static const std::vector<Scenario> v = build();
    return v;
}

const Scenario& scenario(const std::string& id) {
    for (const auto& s : scenarios())
        if (s.id == id) return s;
    throw std::invalid_argument("unknown scenario: " + id);
}

}  // namespace mm
