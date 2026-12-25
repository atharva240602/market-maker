import { Link } from "react-router-dom";
import { OPTION_FEES } from "../../../shared/chain";
import { useEngine } from "../engine";
import { price } from "../ui";

export default function How() {
  const { byId } = useEngine(), cash = byId("midcap")!, fut = byId("nifty")!;
  const p = (v: number) => `${(v * 100).toFixed(5).replace(/0+$/, "").replace(/\.$/, "")}%`;
  const rows: [string, number, number, number][] = [["STT, on sales", cash.fees.taxSell, fut.fees.taxSell, OPTION_FEES.taxSell], ["Exchange charge, each side", cash.fees.exchange, fut.fees.exchange, OPTION_FEES.exchange],
    ["Stamp duty, on purchases", cash.fees.stampBuy, fut.fees.stampBuy, OPTION_FEES.stampBuy], ["SEBI fee, each side", cash.fees.regulator, fut.fees.regulator, OPTION_FEES.regulator]];
  return <main className="page"><div className="prose"><h1>How it works</h1>
    <p>A market maker offers to buy and sell at the same time and earns the gap between the two prices. The danger is trading with someone who knows more. This app simulates both kinds of trader and splits the result into its parts.</p>
    <h2>The market</h2>
    <p>There are two prices. The <b>public mid</b> is what everyone sees. The <b>true value</b> includes news that only some traders have. The mid catches up with the news gradually, closing half the gap every {cash.newsHalfLife} steps ({(cash.newsHalfLife / 25).toFixed(1)} seconds of play).</p>
    <p>Uninformed traders buy or sell at random, if your price is close enough to the mid. Informed traders act only when a quote is wrong in their favour. Two competing market makers quote around the mid as well, and will trade against you if your quote goes stale. Orders match in a real order book: best price first, then first come, first served.</p>
    <p>Your quotes reach the market {cash.latency} steps after you decide them. The bots have the same delay and see only what you see.</p>
    <h2>Splitting the P&L</h2>
    <p>For a trade of quantity <code>q</code> (positive when you buy) at price <code>p</code>, with mid <code>M</code>, horizon <code>τ</code> and close <code>T</code>:</p>
    <div className="formula">spread capture = q × (M(t) − p)<br />adverse selection = q × (M(t+τ) − M(t))<br />inventory = q × (M(T) − M(t+τ))<br /><br />net = spread + adverse + inventory − closing cost − charges</div>
    <p>The three parts add up exactly whatever horizon you choose. The horizon only decides how much of a price move is blamed on the trade and how much on holding the position.</p>
    <h2>The bots</h2>
    <p><b>Fixed spread</b> never changes its quotes; it matches the tightest competitor. <b>Inventory skew</b> shifts both quotes against its position. <b>Avellaneda–Stoikov</b> sets width and shift from a formula balancing risk against trading often. <b>Flow-aware</b> also watches for one-sided trading and moves with it.</p>
    <p>Averages over 3,000 simulated days per bot, on days not used for tuning:</p>
    <div className="scroll"><table><thead><tr><th>Net P&L a day (± 95%)</th><th className="n">Mid-cap share</th><th className="n">Results day</th><th className="n">NIFTY futures</th></tr></thead><tbody>
      <tr><td>Fixed spread</td><td className="n">−₹825 ± 202</td><td className="n">−₹3,653 ± 357</td><td className="n">−₹60,131 ± 655</td></tr><tr><td>Inventory skew</td><td className="n">₹404 ± 29</td><td className="n">−₹193 ± 47</td><td className="n">−₹43,066 ± 184</td></tr>
      <tr><td>Avellaneda–Stoikov</td><td className="n">₹130 ± 31</td><td className="n">−₹408 ± 45</td><td className="n">−₹26,697 ± 171</td></tr><tr><td>Flow-aware</td><td className="n">₹802 ± 88</td><td className="n">₹1,552 ± 63</td><td className="n">−₹24,885 ± 347</td></tr></tbody></table></div>
    <p className="dim small">Skew and Avellaneda–Stoikov were kept to competitive widths. Left free, they do best by quoting so wide that they rarely trade. NIFTY bots were tuned before charges, because after charges the best choice is not to trade.</p>
    <h2>Indian charges</h2>
    <div className="scroll"><table><thead><tr><th>Since {new Date(cash.market.feesAsOf).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</th><th className="n">Intraday shares</th><th className="n">Index futures</th><th className="n">Options, on premium</th></tr></thead><tbody>
      {rows.map(([n, a, b, c]) => <tr key={n}><td>{n}</td><td className="n">{p(a)}</td><td className="n">{p(b)}</td><td className="n">{p(c)}</td></tr>)}<tr><td>GST, on exchange and SEBI charges</td><td className="n">18%</td><td className="n">18%</td><td className="n">18%</td></tr></tbody></table></div>
    <p>So a buy and a sale need a spread of ₹{price(cash.breakeven)} on a ₹600 share, and {price(fut.breakeven)} points on NIFTY futures at 25,000, before any profit. Brokerage is left out. These rates were gathered from exchange circulars and broker pages; check official schedules before relying on them.</p>
    <h2>Option quotes</h2>
    <p>NSE's terms don't allow automated collection from its website, so this app doesn't do it. You can open a chain you downloaded yourself, or connect your own broker account. The forward comes from put–call parity, and each implied volatility from inverting Black–Scholes on that forward. <Link to="/options">Open the option chain</Link></p>
    <h2>Checking the results</h2>
    <p>The simulator and pricer are written in C++ and compiled to WebAssembly. The same file runs in your browser and on the server, which replays every ranked round from your quotes and ignores any score sent to it. Tests check that the P&L parts equal the cash account, that adverse selection disappears when nobody has private news, and that the break-even spread matches the Glosten–Milgrom model.</p>
    <h2>Limits</h2>
    <p>Your trades don't move the price, so you and the bots can be compared on identical days. Trader behaviour is invented, not fitted to NSE data, so results compare strategies and don't predict real profits. A determined cheat could also work out a day in advance from its seed: the leaderboard proves a result was achieved in the simulator, not that a person did it unaided.</p>
  </div></main>;
}
