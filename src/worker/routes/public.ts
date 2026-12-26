import { Hono, type Context } from "hono";
import { LIMITS, TERMS_TEXT, TERMS_VERSION, TIER_MAX_BYTES, TIER_NAMES, TIER_VERSION } from "../../shared/protocol";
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
  const key = `${c.req.path}?${c.req.query("project") ?? ""}`;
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

interface ProjectRow {
  id: number;
  stats_json: string | null;
  [key: string]: unknown;
}

const PROJECT_COLS = `p.id, p.slug, p.name, p.summary, p.repo_full_name, p.default_branch, p.target, p.platform, p.arch,
  p.compiler, p.paused, p.legal_basis, p.instructions_revision, p.last_revision, p.last_sync_at, p.stats_json,
  u.login AS maintainer`;

const shape = ({ id, stats_json, ...p }: ProjectRow) => ({ ...p, stats: stats_json ? JSON.parse(stats_json) : null });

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
      return { projects: results.map(shape) };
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
      // Self-accepted work (maintainer crediting their own project) is excluded from rankings.
      const { results } = await c.env.DB.prepare(
        `SELECT u.login, COUNT(*) AS functions, SUM(s.size) AS bytes,
                COUNT(DISTINCT s.project_id || '#' || s.pr_number) AS prs, COUNT(DISTINCT s.project_id) AS projects
         FROM submissions s JOIN users u ON u.id = s.user_id
         WHERE ${ACCEPTED} AND s.self_accepted = 0 AND u.public_profile = 1 AND u.suspended = 0 AND ${projectFilter}
         GROUP BY u.id ORDER BY bytes DESC, functions DESC LIMIT 100`,
      )
        .bind(c.req.query("project") ?? null)
        .all();
      return { leaderboard: results };
    }),
  )
  .get("/models", (c) =>
    cached(c, 300, async () => {
      const db = c.env.DB;
      const [attempts, accepted] = await db.batch([
        db.prepare(
          `SELECT a.model, a.effort, a.tier, p.arch, p.compiler,
                  SUM(a.outcome = 'matched') AS matched, SUM(a.outcome = 'failed') AS failed,
                  AVG(CASE WHEN a.outcome = 'matched' THEN a.duration_s END) AS avg_seconds,
                  AVG(CASE WHEN a.outcome = 'matched' THEN a.tokens_in + a.tokens_out END) AS avg_tokens
           FROM attempts a JOIN projects p ON p.id = a.project_id
           WHERE p.status = 'approved' AND a.model IS NOT NULL AND a.outcome != 'released'
           GROUP BY a.model, a.effort, a.tier, p.arch, p.compiler LIMIT 2000`,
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
