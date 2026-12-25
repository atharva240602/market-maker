import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { Component, lazy, StrictMode, Suspense, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Link, Route, Routes, useLocation } from "react-router-dom";
import type { Engine } from "../../shared/engine/twoway.js";
import type { Scenario } from "../../shared/types";
import { EngineContext, loadEngine } from "./engine";
import { Oops } from "./ui";
import Trade from "./pages/Trade";

const Lab = lazy(() => import("./pages/Lab"));
const Options = lazy(() => import("./pages/Options"));
const Pricer = lazy(() => import("./pages/Pricer"));
const Board = lazy(() => import("./pages/Board"));
const Shared = lazy(() => import("./pages/Shared"));
const How = lazy(() => import("./pages/How"));

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? <main className="page"><Oops>This page failed: {this.state.error.message}. <a href=".">Reload</a></Oops></main> : this.props.children; }
}

function ThemeButton() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch { /* private mode */ }
  }, [dark]);
  return <button className="btn" onClick={() => setDark(!dark)} aria-label={`Switch to ${dark ? "light" : "dark"} theme`}>{dark ? "Light" : "Dark"}</button>;
}

function App() {
  const [ready, setReady] = useState<{ engine: Engine; scenarios: Scenario[] } | null>(null);
  const [error, setError] = useState("");
  const path = useLocation().pathname;
  useEffect(() => { loadEngine().then((engine) => setReady({ engine, scenarios: engine.scenarios() })).catch(() => setError("The engine didn't load. This app needs a browser with WebAssembly.")); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  return <>
    <header className="bar"><div className="bar-in">
      <Link className="brand" to="/">Twoway</Link>
      <nav className="nav" aria-label="Main">
        <NavLink to="/" end>Trade</NavLink><NavLink to="/lab">Lab</NavLink><NavLink to="/options">Options</NavLink>
        <NavLink to="/pricer">Pricer</NavLink><NavLink to="/board">Leaderboard</NavLink><NavLink to="/how">How it works</NavLink>
      </nav><ThemeButton />
    </div></header>
    {error ? <main className="page"><Oops>{error}</Oops></main> : !ready ? <main className="page dim">Loading the engine…</main> :
      <EngineContext.Provider value={ready}><Boundary key={path}><Suspense fallback={<main className="page dim">Loading…</main>}><Routes>
        <Route path="/" element={<Trade />} /><Route path="/lab" element={<Lab />} /><Route path="/options" element={<Options />} />
        <Route path="/pricer" element={<Pricer />} /><Route path="/board" element={<Board />} /><Route path="/r/:id" element={<Shared />} />
        <Route path="/how" element={<How />} /><Route path="*" element={<main className="page"><h1>Page not found</h1><p><Link to="/">Go to Trade</Link></p></main>} />
      </Routes></Suspense></Boundary></EngineContext.Provider>}
    <footer className="foot">Prices and traders are simulated. Not investment advice, and not affiliated with NSE.</footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
