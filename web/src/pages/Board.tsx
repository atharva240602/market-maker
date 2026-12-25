import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BENCHMARK, type LeaderRow } from "../../../shared/types";
import { api, useEngine } from "../engine";
import { Card, money, Oops, Seg, STRATEGY, tone } from "../ui";

export default function Board() {
  const { scenarios } = useEngine(), go = useNavigate();
  const [id, setId] = useState("midcap"), [rows, setRows] = useState<LeaderRow[] | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let live = true; setRows(null); setError("");
    api<LeaderRow[]>(`/leaderboard?scenario=${id}`).then((r) => live && setRows(r), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);
  return <main className="page"><div><h1>Leaderboard</h1><p className="lede">Ranked by how much you beat the {STRATEGY[BENCHMARK].name.toLowerCase()} bot on the same day, so an easy day doesn't help. The server replays every round before it counts.</p></div>
    <Seg label="Scenario" value={id} onChange={setId} options={scenarios.filter((s) => s.ranked).map((s) => [s.id, s.name])} />
    {error ? <Oops>{error}</Oops> : !rows ? <p className="dim">Loading…</p> : !rows.length ? <p>No rounds yet. <Link to="/">Play the first one</Link>.</p> :
      <Card><div className="scroll" style={{ maxHeight: "none" }}><table><thead><tr><th>#</th><th>Player</th><th className="n">Against the bot</th><th className="n">Net P&L</th><th className="n">Trades</th><th>Date</th><th /></tr></thead><tbody>
        {rows.map((r, i) => <tr key={r.id} className="click" onClick={() => go(`/r/${r.id}`)}><td className="mono">{i + 1}</td><td>{r.nickname}</td><td className={`n ${tone(r.edge)}`}>{money(r.edge, true)}</td><td className="n">{money(r.net)}</td><td className="n">{r.fills}</td>
          <td>{new Date(r.finishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</td><td><Link to={`/r/${r.id}`} onClick={(e) => e.stopPropagation()}>Replay</Link></td></tr>)}</tbody></table></div></Card>}
  </main>;
}
