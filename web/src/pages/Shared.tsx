import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { unpack, type FinishedRound } from "../../../shared/types";
import { api, useEngine } from "../engine";
import { Oops } from "../ui";
import Review from "./Review";

export default function Shared() {
  const { id } = useParams(), { byId } = useEngine();
  const [saved, setSaved] = useState<FinishedRound | null>(null), [error, setError] = useState("");
  useEffect(() => { api<FinishedRound>(`/rounds/${id}`).then(setSaved, (e) => setError(e.message)); }, [id]);
  const view = useMemo(() => {
    const scenario = saved && byId(saved.scenario);
    return scenario ? { round: { scenario, seed: saved.seed, overrides: null, id: null }, commands: saved.commands.map(unpack) } : null;
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <main className="page"><Oops>{error}</Oops></main>;
  if (!saved || !view) return <main className="page dim">Loading the round…</main>;
  return <Review {...view} saved={saved} />;
}
