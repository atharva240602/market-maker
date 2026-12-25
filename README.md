# Twoway

A market-making simulator for Indian markets, with an NSE option chain analyser and pricer.

**Live app: [twoway.atharvanagare123.workers.dev](https://twoway.atharvanagare123.workers.dev)**

You quote a price to buy and a price to sell for one simulated trading day. Some of the traders who hit your quotes are guessing; others already know where the price is going. Afterwards the app shows where every rupee of P&L came from: spread earned, adverse selection, inventory, and Indian taxes.

- **Trade.** A three-minute day against a real limit order book with NSE tick sizes and charges.
- **Review.** P&L split, what the informed traders knew, and how a bot did on the same day.
- **Lab.** Thousands of simulated days in seconds, comparing four strategies with confidence intervals.
- **Options and Pricer.** Open an NSE chain, get the forward and volatility smile, check whether each spread covers its costs, and price any contract three ways.
- **Leaderboard.** The server replays every ranked round in the same C++ engine, so a browser can't submit a made-up score.

## Results

Net P&L per day, averaged over 3,000 simulated days per bot. None of these days were used for tuning. Intervals are 95%.

| Bot | Mid-cap share | Results day | NIFTY futures |
|---|---:|---:|---:|
| Fixed spread | −₹825 ± 202 | −₹3,653 ± 357 | −₹60,131 ± 655 |
| Inventory skew | ₹404 ± 29 | −₹193 ± 47 | −₹43,066 ± 184 |
| Avellaneda–Stoikov | ₹130 ± 31 | −₹408 ± 45 | −₹26,697 ± 171 |
| Flow-aware | **₹802 ± 88** | **₹1,552 ± 63** | −₹24,885 ± 347 |

- **Managing inventory is what makes the basic bot profitable.** Skewing earns about the same spread as fixed quotes but cuts the average position from 4.7 units to 0.7.
- **Avellaneda–Stoikov controls risk, not information.** It has no concept of an informed trader, and loses on results day.
- **Reading order flow helps most when more traders are informed.**
- **Futures tax decides the outcome on NIFTY.** Since April 2026, a purchase and sale costs about 14 index points in charges, several times the simulated spread.

Skew and Avellaneda–Stoikov were limited to competitive widths; left free, they do best by hardly trading. NIFTY bots were tuned before charges. Trader behaviour is invented rather than fitted to NSE data, so these numbers compare strategies and don't predict real profits.

Reproduce with `mm_cli compare midcap 3000`.

## How it is built

| Part | Technology |
|---|---|
| Engine: order book, simulation, strategies, P&L, option pricing | C++17, compiled natively and to WebAssembly |
| Site | React, TypeScript, Vite |
| API and database | Cloudflare Worker and D1, serverless |

The engine gives **bit-identical** results natively, in the browser and on the server. It uses its own `log` and `exp`, because standard libraries differ in the last digit. A round is stored as a seed plus the player's instructions, and replaying one takes about 3 ms.

[DESIGN.md](DESIGN.md) covers the model and decisions. [DEPLOYMENT.md](DEPLOYMENT.md) covers hosting.

## Tests

- P&L parts equal an independent cash account, for every scenario, bot and horizon
- No adverse selection when nobody has private news
- Break-even spread matches Glosten and Milgrom (1985)
- WebAssembly matches 20 native runs bit for bit
- API: rejects early, repeated, malformed and cross-site submissions, and ignores claimed scores
- NSE file parsing, and recovery of a known forward and volatility from a chain

## Run it

Needs Node 18.15 or later, CMake, a C++17 compiler and [Emscripten](https://emscripten.org).

```
npm install
npm run engine
echo MIN_ROUND_SECONDS=1 > .dev.vars
npm run dev
```

Then open http://127.0.0.1:5530. `.dev.vars` is only for running the API checks locally: `node scripts/api-check.mjs`.

Native tests:

```
cmake -S engine -B engine/build -DCMAKE_BUILD_TYPE=Release
cmake --build engine/build -j 4
ctest --test-dir engine/build -j 4
```

## Option data

NSE's terms prohibit automated collection from its website, so this app doesn't scrape it. Use the CSV you download from NSE's option chain page, or your own Upstox access token.

Not investment advice. Not affiliated with NSE.
