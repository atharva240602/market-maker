# Market-making simulator: design for review

Status: **approved 2026-12-25.** Updated the same day: full web app with a server and database, option pricing in the same app, India first. Hosting is covered in [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. What it is

A website where you quote a two-sided market (bid and ask) in an Indian instrument against simulated order flow. Some of that flow is noise and some knows where the price is going. You can quote by hand, or let a strategy quote. Afterwards the site shows where every rupee of P&L came from.

The question it answers: **did I make money from the spread, and how much of it did informed traders take back?**

Audience: admissions committees and trading interviewers. They should understand it within a minute, and find real depth if they dig.

**Not in scope:** live trading, investment signals, user accounts.

## 2. Key decisions

| # | Decision | Choice | Why | Rejected |
|---|---|---|---|---|
| 1 | Form | Serverless web app, no login | One link opens it; leaderboard and shared replays; free when idle | Static site only: nowhere to store or verify scores |
| 2 | Engine | C++17, compiled to WebAssembly | Fast enough for thousands of sessions in the browser; same toolchain as the option pricer | Python backend: needs a server and cold-starts. TypeScript: simpler, but a weaker showcase |
| 3 | Data | Simulated, using real NSE rules and fees | We know the true price and who was informed, so the P&L split can be checked. Real data never reveals who was informed | NSE tick data: licensed, and can't be redistributed |
| 4 | Default instrument | Synthetic ₹600 mid-cap share, intraday | Its spread can plausibly cover Indian taxes (section 3) | NIFTY futures as default: fees swamp the spread |
| 5 | Matching | Real limit order book with price-time priority and competing quotes | Tick size and queue position matter | Formula for fill probability: simpler, but hides the queue |
| 6 | Price process | Not affected by the player's trades | You and the bot face identical prices and arrivals, so comparison is fair | Full market impact: more realistic, but breaks that comparison |
| 7 | P&L split | Exact identity, tested to add up | No unexplained remainder | Regression-style attribution |
| 8 | Front end | React and TypeScript | Seven linked screens sharing state | Plain JavaScript: hard to maintain at this size |
| 9 | Scores | Server replays the round in the same C++ engine | A browser can't submit a made-up score | Trusting the client |
| 10 | Option quotes | NSE file opened by the user, or the user's own broker token | NSE's terms prohibit automated collection | Scraping NSE |

## 3. Why the Indian setting matters

Futures STT rose from 0.02% to **0.05%** of sell value on 1 April 2026. Approximate cost of buying and selling once, excluding brokerage:

| Basis points of traded value | NIFTY futures | Intraday share |
|---|---:|---:|
| STT (sell side) | 5.00 | 2.50 |
| Exchange charges (both sides) | 0.37 | 0.61 |
| Stamp duty (buy side) | 0.20 | 0.30 |
| SEBI fee (both sides) | 0.02 | 0.02 |
| GST, assumed 18% of exchange and SEBI charges | 0.07 | 0.11 |
| **Total** | **5.66** | **3.55** |
| **Break-even spread** | **about 14 points at 25,000 (141 ticks of 0.10)** | **about ₹0.21 at ₹600 (4 ticks of 0.05)** |

So earning the spread on NIFTY futures doesn't work at these rates unless the quoted spread is around 14 points, before any adverse selection. The site will show this as an "STT wall": the minimum viable spread for each instrument. It is the project's most distinctive Indian angle.

Instruments at launch:

- **Mid-cap share** (default): ₹600, tick 0.05
- **NIFTY futures:** about 25,000, tick 0.10, lot 65
- **Practice:** no fees, for learning the mechanics

Rates live in one dated config file. STT, tick sizes and lot size come from the sources in section 10. Exchange charges come from broker pages and a third-party summary; stamp duty, SEBI fee and GST are less well confirmed. **All must be checked against official schedules before launch.**

## 4. Simulation model

Two prices drive everything:

- **True value `V`**: a random walk with occasional jumps (news). Hidden during play, revealed afterwards.
- **Public mid `M`**: visible, and catches up with `V` at speed `κ`. The gap `V − M` is what informed traders know and you don't.

| Participant | Behaviour |
|---|---|
| Uninformed traders | Arrive at random and buy or sell regardless of `V`; less likely to trade at worse prices |
| Informed traders | See `V` with some noise; buy only if it is above your ask, sell only if below your bid |
| Competing market makers | Quote around `M` with their own spread and size, so you can't quote absurdly wide |
| You or the bot | Post bid, ask and size; subject to a small quote delay and an inventory limit |

Main controls: share of informed flow, volatility, jump frequency, and `κ`.

A session represents NSE hours (9:15 to 15:30), compressed to about three minutes for manual play. Remaining inventory is closed at the end, at a cost.

Prices and arrivals use separate random streams from one seed. The same seed always gives the same session, and a shared link replays it.

## 5. P&L decomposition

For each fill at price `p`, with signed quantity `q` (positive when we buy), and markout horizon `τ`:

| Part | Formula | Meaning |
|---|---|---|
| Spread capture | `q (M_t − p)` | Edge against the mid when filled |
| Adverse selection | `q (M_{t+τ} − M_t)` | Mid's move just after the fill; negative when picked off |
| Inventory | `q (M_T − M_{t+τ})` | Gain or loss from still holding the position |

**Net P&L = spread capture + adverse selection + inventory − closing cost − fees**

The first three telescope to `q (M_T − p)`, so the total is exact for any `τ`. If a session ends within `τ` of a fill, the horizon is cut to `T`.

`τ` is a judgement call: it moves money between adverse selection and inventory. The site will therefore show the split across a range of horizons, not one flattering number.

Because this is a simulation, every fill can also be labelled informed or uninformed. That lets us check the markout estimate, which is all a real desk has, against the truth.

## 6. Strategies

1. **Fixed spread:** the baseline.
2. **Inventory skew:** shifts both quotes to work off the position.
3. **Avellaneda–Stoikov:** the standard model. Its centre is `M − Qγσ²(T−t)`, where `Q` is inventory; its spread grows with volatility and risk aversion `γ`.
4. **Flow-aware:** estimates from recent one-sided trading that informed traders are active, then widens and shifts. Sees only public information.

Avellaneda–Stoikov has no informed traders in it. I expect it to control inventory but still lose to informed flow, which is what the fourth strategy tries to fix. If results disagree, we report what we find.

## 7. The app

| Screen | Purpose |
|---|---|
| **Trade** | Play a round: book, chart, quote controls, inventory, live P&L |
| **Review** | P&L waterfall, markout curve, true value revealed, and the bot on the same seed. Shareable link |
| **Lab** | Thousands of sessions: compare strategies, map P&L by spread and informed share |
| **Options** | Load an NSE chain: forward from put-call parity, volatility smile, and whether each spread covers its costs |
| **Pricer** | Black-Scholes, Greeks, binomial tree and Monte Carlo for any contract |
| **Leaderboard** | Rounds verified by the server |
| **How it works** | Model, formulas, dated fee table, limitations |

The parts connect: an option row opens in the pricer, and a chain's implied volatility can drive a NIFTY futures session.

## 8. Technology

| Layer | Choice |
|---|---|
| Engine | C++17: simulator plus the existing option pricer, one WebAssembly module |
| Interface | React, TypeScript, Vite |
| API and database | Cloudflare Worker, D1 |
| Tests | GoogleTest, Vitest, browser checks |
| Delivery | GitHub Actions |

```
market-maker/
  engine/   C++ simulator (mm) and pricer, tests, CLI, bindings
  web/      React app
  worker/   API, database migrations
```

A human and a bot send the same quote commands and see the same public information, so the bot cannot cheat.

## 9. Proving it is right

- P&L parts sum to cash plus inventory value, to within a millionth of a rupee, on every randomised test session.
- With no informed traders and a driftless price, average adverse selection is statistically zero.
- In a simplified one-step market, the measured break-even half-spread matches the Glosten–Milgrom result: informed share × size of the value move.
- The mid's average catch-up after a fill matches `(V − M)(1 − e^(−κτ))` when nothing else moves `V`.
- Order book tests: price-time priority, partial fills, cancels.
- Same seed gives the same result natively and in the browser.
- Strategies are tuned on one set of seeds and reported on another.

### Known limitations

- Your trades don't move the market.
- Flow is stylised, not calibrated to NSE order data. Results compare strategies; they don't predict real profits.
- One instrument at a time, no hedging.

## 10. Later

US markets, options market making, hedging.

### Sources

- [NSE circular: STT from 1 April 2026](https://nsearchives.nseindia.com/content/circulars/FATAX73524.pdf)
- [NSE circular: cash tick sizes](https://nsearchives.nseindia.com/content/circulars/CMTR67133.pdf) and [index futures tick sizes](https://nsearchives.nseindia.com/content/circulars/FAOP67135.pdf)
- [Navia: intraday STT unchanged](https://navia.co.in/blog/what-is-stt-and-what-do-you-actually-pay-per-segment/)
- [Summary of NSE transaction charges from 1 March 2026](https://rhnvrm.github.io/stock-market-circulars/circulars/nse/2026/nse-2026-02-27-f0042baf6ef37ea8-revision-in-transaction-charges)
- [Angel One: stamp duty and SEBI fee](https://www.angelone.in/angel-one-brokerage-charges)
- [Anand Rathi: NIFTY lot size](https://anandrathi.com/ar-finshala/share-market/nifty-futures-contract)

These were read as search extracts, not full documents.
