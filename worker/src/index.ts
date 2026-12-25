import { fromUpstox } from "../../shared/chain";
import { BENCHMARK, STEPS_PER_SECOND, unpack, type FinishedRound, type LeaderRow, type StartedRound } from "../../shared/types";
import { getEngine } from "./engine";
import { chainRequest, commands, HttpError, nickname } from "./validate";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  IP_SALT?: string;
  /** Local testing only: shortens how long a ranked round must take. */
  MIN_ROUND_SECONDS?: string;
}

const HOUR = 3600_000;
const ROUND_EXPIRES = HOUR / 2;
const MAX_BODY = 64 * 1024;

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" },
  });

async function readBody(req: Request): Promise<any> {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "Request is too large.");
  try { return JSON.parse(text); } catch { throw new HttpError(400, "Request is not valid JSON."); }
}

/** Counts requests per address and time window. Only a salted hash of the address is stored. */
async function limit(env: Env, req: Request, action: string, max: number, windowMs: number) {
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.IP_SALT ?? ""}|${ip}`));
  const hash = [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const window = Math.floor(Date.now() / windowMs) * windowMs;
  const row = await env.DB.prepare(
    "INSERT INTO rate (key, window, hits) VALUES (?1, ?2, 1) ON CONFLICT DO UPDATE SET hits = hits + 1 RETURNING hits",
  ).bind(`${action}:${hash}`, window).first<{ hits: number }>();
  if ((row?.hits ?? 0) > max) throw new HttpError(429, "Too many requests. Try again later.");
}

async function startRound(req: Request, env: Env) {
  const body = await readBody(req);
  const engine = await getEngine();
  const scenario = engine.scenarios().find((s) => s.id === body?.scenario);
  if (!scenario?.ranked) throw new HttpError(400, "That scenario isn't ranked.");
  await limit(env, req, "start", 40, HOUR);

  const [seed] = crypto.getRandomValues(new Uint32Array(1));
  const bot = engine.runStrategy(scenario.id, seed, BENCHMARK, null, null, false);
  if ("error" in bot) throw new Error(bot.error);
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  await env.DB.prepare("INSERT INTO rounds (id, scenario, seed, benchmark, started_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, scenario.id, seed, bot.pnl.net, Date.now()).run();
  return json({ id, seed, scenario: scenario.id } satisfies StartedRound, 201);
}

interface Row {
  id: string; scenario: string; seed: number; benchmark: number; started_at: number; finished_at: number | null;
  nickname: string; commands: string; net: number; edge: number; fills: number; checksum: number;
}

/** The browser sends what the player did, never what they scored. The score is recomputed here. */
async function finishRound(req: Request, env: Env, id: string) {
  const body = await readBody(req);
  const name = nickname(body?.nickname);
  const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = ?").bind(id).first<Row>();
  if (!round) throw new HttpError(404, "Round not found.");
  if (round.finished_at) throw new HttpError(409, "This round is already on the board.");

  const engine = await getEngine();
  const scenario = engine.scenarios().find((s) => s.id === round.scenario)!;
  const now = Date.now(), elapsed = now - round.started_at;
  const fastest = Number(env.MIN_ROUND_SECONDS ?? (scenario.steps / STEPS_PER_SECOND) * 0.95) * 1000;
  if (elapsed < fastest) throw new HttpError(400, "That round finished faster than it can be played.");
  if (elapsed > ROUND_EXPIRES) throw new HttpError(410, "This round has expired. Start a new one.");

  const cmds = commands(body?.commands, scenario.steps);
  const result = engine.replay(round.scenario, round.seed, cmds.map(unpack), null, false);
  if ("error" in result) throw new HttpError(400, "The round could not be replayed.");
  if (result.fillCount === 0) throw new HttpError(400, "A ranked round needs at least one trade.");

  const net = result.pnl.net, edge = net - round.benchmark;
  const saved = await env.DB.prepare(
    `UPDATE rounds SET finished_at = ?, nickname = ?, commands = ?, net = ?, edge = ?, fills = ?, checksum = ?
     WHERE id = ? AND finished_at IS NULL`,
  ).bind(now, name, JSON.stringify(cmds), net, edge, result.fillCount, result.checksum, id).run();
  if (saved.meta.changes !== 1) throw new HttpError(409, "This round is already on the board.");

  // Counting is capped so the query stays cheap however large the board grows.
  const above = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM (SELECT 1 FROM rounds WHERE scenario = ? AND finished_at IS NOT NULL AND edge > ? LIMIT 1000)",
  ).bind(round.scenario, edge).first<{ n: number }>();
  return json({
    id, scenario: round.scenario, seed: round.seed, nickname: name, commands: cmds, net, benchmark: round.benchmark, edge,
    fills: result.fillCount, checksum: result.checksum, finishedAt: now, rank: (above?.n ?? 0) + 1,
  } satisfies FinishedRound);
}

async function getRound(env: Env, id: string) {
  const r = await env.DB.prepare("SELECT * FROM rounds WHERE id = ? AND finished_at IS NOT NULL").bind(id).first<Row>();
  if (!r) throw new HttpError(404, "Round not found.");
  return json({
    id: r.id, scenario: r.scenario, seed: r.seed, nickname: r.nickname, commands: JSON.parse(r.commands), net: r.net,
    benchmark: r.benchmark, edge: r.edge, fills: r.fills, checksum: r.checksum, finishedAt: r.finished_at!,
  } satisfies FinishedRound, 200, "public, max-age=3600");
}

async function leaderboard(url: URL, env: Env) {
  const scenario = url.searchParams.get("scenario") ?? "midcap";
  const { results } = await env.DB.prepare(
    `SELECT id, nickname, net, benchmark, edge, fills, finished_at AS finishedAt FROM rounds
     WHERE scenario = ? AND finished_at IS NOT NULL ORDER BY edge DESC LIMIT 50`,
  ).bind(scenario).all<LeaderRow>();
  return json(results, 200, "public, max-age=10");
}

/** Forwards one request with the caller's own broker token. Neither the token nor the quotes are kept. */
async function brokerChain(req: Request, env: Env) {
  const token = req.headers.get("x-broker-token") ?? "";
  if (!/^[\w.~+/=-]{20,4096}$/.test(token)) throw new HttpError(400, "Paste a valid Upstox access token.");
  const { underlying, key, expiry } = chainRequest(await readBody(req));
  await limit(env, req, "chain", 30, 60_000);
  const url = new URL("https://api.upstox.com/v2/option/chain");
  url.searchParams.set("instrument_key", key);
  url.searchParams.set("expiry_date", expiry);
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: "application/json", authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch { throw new HttpError(502, "Upstox didn't respond. Try again."); }
  if (res.status === 401) throw new HttpError(401, "Upstox rejected the token. Tokens expire daily, so generate a new one.");
  if (!res.ok) throw new HttpError(502, `Upstox returned an error (${res.status}).`);
  const body = await res.json();
  try { return json(fromUpstox(body, underlying)); }
  catch (e) { throw new HttpError(502, (e as Error).message); }
}

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url), path = url.pathname, method = req.method;
  if (method === "POST") {
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== url.host) throw new HttpError(403, "Cross-site requests aren't allowed.");
  }
  const round = path.match(/^\/api\/rounds\/([0-9a-f]{16})(\/finish)?$/);
  if (method === "GET" && path === "/api/health") return json({ ok: true, scenarios: (await getEngine()).scenarios().length });
  if (method === "GET" && path === "/api/leaderboard") return leaderboard(url, env);
  if (method === "GET" && round && !round[2]) return getRound(env, round[1]);
  if (method === "POST" && path === "/api/rounds") return startRound(req, env);
  if (method === "POST" && round?.[2]) return finishRound(req, env, round[1]);
  if (method === "POST" && path === "/api/chain") return brokerChain(req, env);
  throw new HttpError(404, "Not found.");
}

export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try { return await route(req, env); }
    catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e instanceof Error ? e.message : "unknown error");
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
  /** Daily clean-up of abandoned rounds and old rate-limit rows. */
  async scheduled(_event, env) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rounds WHERE finished_at IS NULL AND started_at < ?").bind(Date.now() - 24 * HOUR),
      env.DB.prepare("DELETE FROM rate WHERE window < ?").bind(Date.now() - 2 * HOUR),
    ]);
  },
} satisfies ExportedHandler<Env>;
