#pragma once

#include <string>
#include <vector>

namespace mm {

// Charges on one fill. Rates are fractions of traded value unless stated otherwise.
// per_share and per_share_sell are unused in India; US exchange and FINRA fees need them.
struct FeeSchedule {
    double tax_buy = 0, tax_sell = 0;    // STT in India
    double exchange = 0;                 // each side
    double regulator = 0;                // SEBI fee, each side
    double stamp_buy = 0;
    double gst = 0;                      // on exchange + regulator charges
    double per_share = 0, per_share_sell = 0;
};

struct FeeBreakdown {
    double tax = 0, exchange = 0, regulator = 0, stamp = 0, gst = 0;
    double total() const { return tax + exchange + regulator + stamp + gst; }
    FeeBreakdown& operator+=(const FeeBreakdown& o);
};

FeeBreakdown fee_on_fill(const FeeSchedule& f, bool buy, double price, double qty);

// Quoted spread at which a buy plus a sell at `price` exactly pays its own charges.
double breakeven_spread(const FeeSchedule& f, double price);

// Everything that differs between countries.
struct MarketProfile {
    std::string id, name, currency, symbol, locale, exchange, tax_name, fees_as_of;
    double session_minutes = 0;
    int trading_days = 0;
};
const MarketProfile& market(const std::string& id);  // throws if unknown

struct Scenario {
    std::string id, name, blurb, market = "IN";
    bool ranked = true;

    double spot = 600.0;
    double tick = 0.05;
    int unit = 100;           // shares (or one lot) per quote unit
    int max_units = 10;       // inventory limit
    FeeSchedule fees;

    // Time
    int steps = 4500;
    double minutes = 375;     // market time the session represents
    int latency = 2;          // steps between deciding a quote and it reaching the book

    // Prices, as fractions of spot
    double daily_vol = 0.012; // public price noise over a full trading day
    double news_rate = 0.012; // chance per step of private news
    double news_size = 0.0016;// standard deviation of one piece of news
    double news_half_life = 60; // steps for half of the news to reach the public mid

    // Flow
    double arrival = 0.075;   // chance per step that a trader arrives
    double informed = 0.30;   // share of arrivals who know the true value
    double informed_noise = 0.0002;
    double slack_min = 0.0003, slack_mean = 0.0006;  // how far from mid noise traders will pay

    // Competing market makers
    double rival_half[2] = {0.00065, 0.00085};
    int rival_refresh[2] = {2, 5};
    int rival_units = 2;
};

const std::vector<Scenario>& scenarios();
const Scenario& scenario(const std::string& id);  // throws if unknown

}  // namespace mm
