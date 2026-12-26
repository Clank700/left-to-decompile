import { Hono, type Context } from "hono";
import { LIMITS, TERMS_TEXT, TERMS_VERSION, TIER_MAX_BYTES, TIER_NAMES, TIER_VERSION, WINDOWS } from "../../shared/protocol";
import { settle } from "../marathon";
import type { ProjectStats } from "../sync";
import { ApiError, now, type Ctx } from "../util";

/** Provisional guidance, to be replaced by observed results as data arrives. */
const RECOMMENDATIONS = [
  "Small fast models (for example Claude Haiku, GPT Luna) at low effort",
  "Small fast models at medium effort",
  "Mid-size models (for example Claude Sonnet, GPT Terra) at medium effort",
  "Mid-size or large models at high effort",
  "Large models (for example Claude Opus, GPT Astra) at high effort",
  "The strongest model available, at maximum effort, with human help",
];

// The Cache API is inert on workers.dev, so memoise per isolate to protect D1 reads.
const memo = new Map<string, { until: number; value: Promise<unknown> }>();

export function clearMemo() {
  memo.clear();
}

async function cached<T>(c: Context<Ctx>, seconds: number, load: () => Promise<T>) {
  // Ignore unrelated query parameters so they cannot bypass the memo.
  const key = `${c.req.path}?${["project", "window", "category"].map((q) => c.req.query(q)?.slice(0, 40) ?? "").join("&")}`;
  let hit = memo.get(key);
  if (!hit || hit.until < Date.now()) {
    if (memo.size > 500) memo.clear();
    // Storing the promise lets concurrent misses share one query.
    const value = load();
    hit = { until: Date.now() + seconds * 1000, value };
    memo.set(key, hit);
    value.catch(() => memo.delete(key));
  }
  c.header("Cache-Control", `public, max-age=${seconds}`);
  return c.json((await hit.value) as object);
}

interface MarathonRow {
  id: number;
  starts_at: number;
  ends_at: number;
  vote_closes_at: number;
  winner_project_id: number | null;
  start_stats: string | null;
  end_stats: string | null;
}

interface MarathonProject {
  id: number;
  slug: string;
  name: string;
  platform: string;
  repo_full_name: string;
  art_json: string | null;
  marathon_ready: number;
  stats_json: string | null;
}

interface ProjectRow {
  id: number;
  stats_json: string | null;
  [key: string]: unknown;
}

const PROJECT_COLS = `p.id, p.slug, p.name, p.summary, p.repo_full_name, p.default_branch, p.target, p.platform, p.arch,
  p.compiler, p.paused, p.legal_basis, p.instructions_revision, p.last_revision, p.last_sync_at, p.stats_json,
  p.franchise, p.marathon_ready, p.art_json, u.login AS maintainer`;

interface Art { revision: string; cover: string | null; banner: string | null }

/** Art is served by GitHub from the project's own repository at the reviewed revision. */
export function artUrls(repo: string, artJson: string | null) {
  const art = artJson ? (JSON.parse(artJson) as Art) : null;
  const url = (name: string, ext: string | null | undefined) =>
    art && ext ? `https://raw.githubusercontent.com/${repo}/${art.revision}/.ltd/${name}.${ext}` : null;
  return { cover_url: url("cover", art?.cover), banner_url: url("banner", art?.banner) };
}

const shape = ({ id, stats_json, art_json, ...p }: ProjectRow) => ({
  ...p,
  ...artUrls(p.repo_full_name as string, art_json as string | null),
  stats: stats_json ? JSON.parse(stats_json) : null,
});

/** Unknown values fall back to all time. */
function since(window: string | undefined) {
  const seconds = WINDOWS[window as keyof typeof WINDOWS] ?? 0;
  return seconds ? now() - seconds : 0;
}

const CATEGORIES = ["bytes", "functions", "projects", "breakthroughs"] as const;

export interface Point {
  day: string;
  matched_bytes: number;
  total_bytes: number;
}

/** Up to 90 days of snapshots per approved project. A day without a sync has no point. */
async function progressHistory(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT s.project_id, s.day, s.matched_bytes, s.total_bytes FROM snapshots s
       JOIN projects p ON p.id = s.project_id
       WHERE p.status = 'approved' AND s.day >= date('now', '-90 days') ORDER BY s.project_id, s.day`,
    )
    .all<Point & { project_id: number }>();
  const by = new Map<number, Point[]>();
  for (const { project_id, ...point } of results) {
    if (!by.has(project_id)) by.set(project_id, []);
    by.get(project_id)!.push(point);
  }
  return by;
}

const ACCEPTED = `s.status = 'accepted'`;
const projectFilter = `(?1 IS NULL OR s.project_id = (SELECT id FROM projects WHERE slug = ?1))`;

export const publicRoutes = new Hono<Ctx>()
  .get("/meta", (c) =>
    cached(c, 60, async () => ({
      intake: (await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'intake'").first<string>("value")) ?? "open",
      signin: Boolean(c.env.GITHUB_CLIENT_ID),
      terms: { version: TERMS_VERSION, text: TERMS_TEXT },
      tier_version: TIER_VERSION,
      tiers: TIER_NAMES.map((name, i) => ({
        tier: i + 1,
        name,
        max_bytes: TIER_MAX_BYTES[i] ?? null,
        recommendation: RECOMMENDATIONS[i],
        provisional: true,
      })),
      limits: LIMITS,
    })),
  )
  .get("/projects", (c) =>
    cached(c, 60, async () => {
      const { results } = await c.env.DB.prepare(
        `SELECT ${PROJECT_COLS} FROM projects p JOIN users u ON u.id = p.maintainer_id
         WHERE p.status = 'approved' ORDER BY p.name LIMIT 200`,
      ).all<ProjectRow>();
      const history = await progressHistory(c.env.DB);
      return { projects: results.map((p) => ({ ...shape(p), history: history.get(p.id) ?? [] })) };
    }),
  )
  .get("/projects/:slug", (c) =>
    cached(c, 30, async () => {
      const db = c.env.DB;
      const p = await db
        .prepare(`SELECT ${PROJECT_COLS} FROM projects p JOIN users u ON u.id = p.maintainer_id WHERE p.slug = ? AND p.status = 'approved'`)
        .bind(c.req.param("slug"))
        .first<ProjectRow>();
      if (!p) throw new ApiError(404, "unknown_project");
      const [history, ltd, reserved, pending] = await db.batch<Record<string, number>>([
        db.prepare("SELECT day, total_bytes, matched_bytes, total_count, matched_count FROM snapshots WHERE project_id = ? ORDER BY day DESC LIMIT 90").bind(p.id),
        db.prepare(`SELECT COUNT(*) AS functions, COALESCE(SUM(size),0) AS bytes FROM submissions s WHERE s.project_id = ? AND ${ACCEPTED}`).bind(p.id),
        db.prepare("SELECT COUNT(*) AS n FROM claims x JOIN tasks t ON t.claim_id = x.id WHERE x.project_id = ? AND x.expires_at > ?").bind(p.id, now()),
        db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE project_id = ? AND status IN ('reported','verified')").bind(p.id),
      ]);
      return {
        project: shape(p),
        history: history!.results.reverse(),
        ltd: ltd!.results[0],
        reserved: reserved!.results[0]!.n,
        pending_review: pending!.results[0]!.n,
      };
    }),
  )
  .get("/stats", (c) =>
    cached(c, 120, async () => {
      const db = c.env.DB;
      const from = since(c.req.query("window"));
      const [projects, credit, daily, reserved, waiting] = await db.batch<Record<string, number | string>>([
        db.prepare("SELECT stats_json FROM projects WHERE status = 'approved'"),
        db.prepare(
          `SELECT COUNT(DISTINCT s.user_id) AS contributors, COUNT(*) AS functions, COALESCE(SUM(s.size), 0) AS bytes,
                  COUNT(DISTINCT s.project_id || '#' || s.pr_number) AS prs, COALESCE(SUM(s.breakthrough), 0) AS breakthroughs
           FROM submissions s JOIN projects p ON p.id = s.project_id
           WHERE ${ACCEPTED} AND p.status = 'approved' AND s.accepted_at >= ?`,
        ).bind(from),
        db.prepare(
          `SELECT date(s.accepted_at, 'unixepoch') AS day, COUNT(*) AS functions, SUM(s.size) AS bytes
           FROM submissions s JOIN projects p ON p.id = s.project_id
           WHERE ${ACCEPTED} AND p.status = 'approved' AND s.accepted_at >= ? GROUP BY day ORDER BY day DESC LIMIT 90`,
        ).bind(Math.max(from, now() - 90 * 86400)),
        db.prepare("SELECT COUNT(*) AS n FROM claims x JOIN tasks t ON t.claim_id = x.id WHERE x.expires_at > ?").bind(now()),
        db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status IN ('reported','verified')"),
      ]);
      const totals = { projects: 0, completed: 0, functions: 0, matched_functions: 0, bytes: 0, matched_bytes: 0 };
      for (const row of projects!.results) {
        totals.projects++;
        if (!row.stats_json) continue;
        const s = JSON.parse(row.stats_json as string) as ProjectStats;
        if (s.total && s.matched === s.total) totals.completed++;
        totals.functions += s.total;
        totals.matched_functions += s.matched;
        totals.bytes += s.total_bytes;
        totals.matched_bytes += s.matched_bytes;
      }
      return {
        // Upstream totals include all matching work, not only what came through LTD.
        upstream: totals,
        ltd: { ...credit!.results[0], daily: daily!.results.reverse() },
        reserved: reserved!.results[0]!.n,
        awaiting_review: waiting!.results[0]!.n,
      };
    }),
  )
  .get("/activity", (c) =>
    cached(c, 30, async () => {
      const { results } = await c.env.DB.prepare(
        `SELECT s.status, s.size, s.tier, s.updated_at AS at, p.slug AS project, p.name AS project_name,
                CASE WHEN u.public_profile = 1 THEN u.login END AS login
         FROM submissions s JOIN projects p ON p.id = s.project_id JOIN users u ON u.id = s.user_id
         WHERE p.status = 'approved' AND s.status IN ('reported','verified','accepted')
         ORDER BY s.id DESC LIMIT 50`,
      ).all();
      return { activity: results };
    }),
  )
  .get("/leaderboard", (c) =>
    cached(c, 120, async () => {
      // The column name comes from a fixed list, never from the request itself.
      const by = CATEGORIES.find((x) => x === c.req.query("category")) ?? "bytes";
      const { results } = await c.env.DB.prepare(
        `SELECT u.login, u.avatar_url, COUNT(*) AS functions, SUM(s.size) AS bytes,
                COUNT(DISTINCT s.project_id || '#' || s.pr_number) AS prs, COUNT(DISTINCT s.project_id) AS projects,
                SUM(s.breakthrough) AS breakthroughs
         FROM submissions s JOIN users u ON u.id = s.user_id JOIN projects p ON p.id = s.project_id
         WHERE ${ACCEPTED} AND p.status = 'approved' AND u.public_profile = 1 AND u.suspended = 0 AND ${projectFilter}
           AND s.accepted_at >= ?2
         GROUP BY u.id ${by === "breakthroughs" ? "HAVING SUM(s.breakthrough) > 0" : ""}
         ORDER BY ${by} DESC, bytes DESC, functions DESC LIMIT 100`,
      )
        .bind(c.req.query("project") ?? null, since(c.req.query("window")))
        .all();
      return { leaderboard: results };
    }),
  )
  .get("/models", (c) =>
    cached(c, 300, async () => {
      const db = c.env.DB;
      const [attempts, accepted] = await db.batch([
        db.prepare(
          `SELECT a.model, a.effort, a.agent, a.tier, p.arch, p.compiler,
                  SUM(a.outcome = 'matched') AS matched, SUM(a.outcome = 'failed') AS failed,
                  AVG(CASE WHEN a.outcome = 'matched' THEN a.duration_s END) AS avg_seconds,
                  AVG(CASE WHEN a.outcome = 'matched' THEN a.tokens_in + a.tokens_out END) AS avg_tokens
           FROM attempts a JOIN projects p ON p.id = a.project_id
           WHERE p.status = 'approved' AND a.model IS NOT NULL AND a.outcome != 'released'
           GROUP BY a.model, a.effort, a.agent, a.tier, p.arch, p.compiler LIMIT 2000`,
        ),
        db.prepare(
          `SELECT s.model, s.tier, COUNT(*) AS functions, SUM(s.size) AS bytes
           FROM submissions s JOIN projects p ON p.id = s.project_id
           WHERE ${ACCEPTED} AND p.status = 'approved' AND s.model IS NOT NULL GROUP BY s.model, s.tier LIMIT 2000`,
        ),
      ]);
      return { provenance: "self-reported", attempts: attempts!.results, accepted: accepted!.results };
    }),
  )
  .get("/pulse", (c) =>
    cached(c, 30, async () => {
      const db = c.env.DB;
      await settle(db);
      const t = now();
      const [working, day, recent, marathon] = await db.batch<Record<string, number | string | null>>([
        db.prepare(
          `SELECT COUNT(DISTINCT x.id) AS agents, COUNT(DISTINCT x.user_id) AS people, COUNT(*) AS functions
           FROM tasks k JOIN claims x ON x.id = k.claim_id WHERE k.claim_id IS NOT NULL AND x.expires_at > ?`,
        ).bind(t),
        db.prepare("SELECT COUNT(*) AS functions, COALESCE(SUM(size), 0) AS bytes FROM submissions WHERE status = 'accepted' AND accepted_at >= ?").bind(t - 86400),
        db.prepare(
          `SELECT s.status, s.size, s.breakthrough, s.updated_at AS at, p.slug AS project, p.name AS project_name,
                  CASE WHEN u.public_profile = 1 THEN u.login END AS login
           FROM submissions s JOIN projects p ON p.id = s.project_id JOIN users u ON u.id = s.user_id
           WHERE p.status = 'approved' AND s.status IN ('reported','verified','accepted') ORDER BY s.id DESC LIMIT 8`,
        ),
        db.prepare(
          `SELECT m.id, m.starts_at, m.ends_at, m.vote_closes_at, p.slug AS winner, p.name AS winner_name
           FROM marathons m LEFT JOIN projects p ON p.id = m.winner_project_id
           WHERE m.cancelled = 0 AND m.ends_at > ? ORDER BY m.starts_at LIMIT 1`,
        ).bind(t),
      ]);
      return { now: t, working: working!.results[0], last_day: day!.results[0], recent: recent!.results, marathon: marathon!.results[0] ?? null };
    }),
  )
  .get("/marathons", (c) =>
    cached(c, 30, async () => {
      const db = c.env.DB;
      await settle(db);
      const t = now();
      const { results: rows } = await db
        .prepare("SELECT * FROM marathons WHERE cancelled = 0 ORDER BY starts_at DESC LIMIT 20")
        .all<MarathonRow>();
      const { results: projects } = await db
        .prepare(
          `SELECT id, slug, name, platform, repo_full_name, art_json, marathon_ready, stats_json FROM projects
           WHERE status = 'approved' LIMIT 200`,
        )
        .all<MarathonProject>();
      const card = (p: MarathonProject) => ({ slug: p.slug, name: p.name, platform: p.platform, ...artUrls(p.repo_full_name, p.art_json) });
      const marathons = [];
      for (const m of rows) {
        const winner = projects.find((p) => p.id === m.winner_project_id);
        const status = t >= m.ends_at ? "ended" : t >= m.starts_at ? "live" : t >= m.vote_closes_at ? "scheduled" : "voting";
        const [votes, joined, people, waiting, working] = await db.batch<Record<string, number | string>>([
          db.prepare("SELECT project_id, COUNT(*) AS n FROM marathon_votes WHERE marathon_id = ? GROUP BY project_id").bind(m.id),
          db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM claims WHERE marathon_id = ?").bind(m.id),
          db.prepare(
            `SELECT u.login, u.public_profile, COUNT(*) AS functions, SUM(s.size) AS bytes, SUM(s.breakthrough) AS breakthroughs
             FROM submissions s JOIN users u ON u.id = s.user_id
             WHERE s.marathon_id = ? AND s.status = 'accepted' GROUP BY u.id ORDER BY bytes DESC LIMIT 200`,
          ).bind(m.id),
          db.prepare("SELECT COUNT(*) AS functions, COALESCE(SUM(size), 0) AS bytes FROM submissions WHERE marathon_id = ? AND status IN ('reported','verified')").bind(m.id),
          db.prepare("SELECT COUNT(DISTINCT x.id) AS n FROM claims x JOIN tasks k ON k.claim_id = x.id WHERE x.marathon_id = ? AND x.expires_at > ?").bind(m.id, t),
        ]);
        const count = (id: number) => Number(votes!.results.find((v) => v.project_id === id)?.n ?? 0);
        const parse = (s: string | null | undefined) => (s ? JSON.parse(s) : null);
        const accepted = people!.results as unknown as { login: string; public_profile: number; functions: number; bytes: number; breakthroughs: number }[];
        marathons.push({
          id: m.id, starts_at: m.starts_at, ends_at: m.ends_at, vote_closes_at: m.vote_closes_at, status,
          winner: winner ? card(winner) : null,
          candidates: status === "voting"
            ? projects.filter((p) => p.marathon_ready).map((p) => ({ ...card(p), votes: count(p.id) })).sort((a, b) => b.votes - a.votes)
            : [],
          progress: winner
            ? { start: parse(m.start_stats), latest: parse(status === "ended" ? m.end_stats : winner.stats_json) }
            : null,
          participants: Number(joined!.results[0]!.n),
          agents_active: Number(working!.results[0]!.n),
          accepted: accepted.reduce((a, x) => ({ functions: a.functions + x.functions, bytes: a.bytes + x.bytes, breakthroughs: a.breakthroughs + x.breakthroughs }),
            { functions: 0, bytes: 0, breakthroughs: 0 }),
          awaiting: waiting!.results[0],
          contributors: accepted.filter((x) => x.public_profile).map(({ public_profile, ...x }) => x),
        });
      }
      return { now: t, marathons };
    }),
  )
  .get("/users/:login", (c) =>
    cached(c, 120, async () => {
      const db = c.env.DB;
      const user = await db
        .prepare("SELECT id, login, avatar_url, created_at FROM users WHERE login = ? AND public_profile = 1 AND suspended = 0")
        .bind(c.req.param("login"))
        .first<{ id: number; login: string }>();
      if (!user) throw new ApiError(404, "unknown_user");
      const [byProject, byTier, months] = await db.batch([
        db.prepare(
          `SELECT p.slug, p.name, COUNT(*) AS functions, SUM(s.size) AS bytes, COUNT(DISTINCT s.pr_number) AS prs,
                  SUM(s.self_accepted) AS self_accepted
           FROM submissions s JOIN projects p ON p.id = s.project_id
           WHERE s.user_id = ? AND ${ACCEPTED} AND p.status = 'approved' GROUP BY p.id`,
        ).bind(user.id),
        db.prepare(`SELECT tier, COUNT(*) AS functions, SUM(size) AS bytes FROM submissions s WHERE user_id = ? AND ${ACCEPTED} GROUP BY tier`).bind(user.id),
        db.prepare(`SELECT strftime('%Y-%m', accepted_at, 'unixepoch') AS month, COUNT(*) AS functions, SUM(size) AS bytes FROM submissions s WHERE user_id = ? AND ${ACCEPTED} GROUP BY month ORDER BY month`).bind(user.id),
      ]);
      const { id, ...profile } = user;
      return { user: profile, projects: byProject!.results, tiers: byTier!.results, months: months!.results };
    }),
  );
