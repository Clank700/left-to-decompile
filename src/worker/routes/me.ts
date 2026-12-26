import { Hono } from "hono";
import { z } from "zod";
import { followSchema, LIMITS, runSchema, tokenSchema, voteSchema } from "../../shared/protocol";
import { settle } from "../marathon";
import { requireUser } from "../auth";
import { share, SHARES } from "./public";
import { ApiError, audit, body, isAdmin, now, randomToken, sha256Hex, type Ctx } from "../util";

export async function mintToken(
  db: D1Database,
  kind: "agent" | "sync",
  userId: number,
  projectId: number | null,
  label: string,
  days: number,
) {
  const live = await db
    .prepare("SELECT COUNT(*) AS n FROM tokens WHERE user_id = ? AND kind = ? AND revoked_at IS NULL AND expires_at > ?")
    .bind(userId, kind, now())
    .first<number>("n");
  if ((live ?? 0) >= LIMITS.tokensPerUser) {
    // Every "copy my message" makes an agent token, so the oldest one gives way. Sync
    // tokens sit in project CI and are only ever revoked on purpose.
    if (kind === "sync") throw new ApiError(429, "too_many_tokens", "Revoke an unused token first.");
    await db
      .prepare(
        `UPDATE tokens SET revoked_at = ?1 WHERE id = (SELECT id FROM tokens
         WHERE user_id = ?2 AND kind = 'agent' AND revoked_at IS NULL AND expires_at > ?1 ORDER BY created_at, id LIMIT 1)`,
      )
      .bind(now(), userId)
      .run();
  }
  const token = `ltd_${kind}_${randomToken()}`;
  const expires = now() + days * 86400;
  await db
    .prepare("INSERT INTO tokens (hash, kind, user_id, project_id, label, created_at, expires_at) VALUES (?,?,?,?,?,?,?)")
    .bind(await sha256Hex(token), kind, userId, projectId, label, now(), expires)
    .run();
  // Shown exactly once; only the hash is stored.
  return { token, expires_at: expires };
}

export const meRoutes = new Hono<Ctx>()
  .use(requireUser)
  .get("/", async (c) => {
    const u = c.get("user");
    const { results: follows } = await c.env.DB.prepare("SELECT kind, value FROM follows WHERE user_id = ?").bind(u.id).all();
    return c.json({ login: u.login, avatar_url: u.avatar_url, public_profile: Boolean(u.public_profile), admin: isAdmin(c.env, u), follows });
  })
  .post("/follows", async (c) => {
    const f = await body(c, followSchema);
    const id = c.get("user").id;
    if (!f.follow)
      await c.env.DB.prepare("DELETE FROM follows WHERE user_id = ? AND kind = ? AND value = ?").bind(id, f.kind, f.value).run();
    else {
      const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM follows WHERE user_id = ?").bind(id).first<number>("n");
      if ((count ?? 0) >= LIMITS.followsPerUser) throw new ApiError(429, "too_many_follows");
      await c.env.DB.prepare("INSERT INTO follows (user_id, kind, value) VALUES (?,?,?) ON CONFLICT DO NOTHING")
        .bind(id, f.kind, f.value)
        .run();
    }
    return c.json({ ok: true });
  })
  .get("/votes", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT v.marathon_id, p.slug FROM marathon_votes v JOIN projects p ON p.id = v.project_id WHERE v.user_id = ?",
    )
      .bind(c.get("user").id)
      .all<{ marathon_id: number; slug: string }>();
    return c.json({ votes: Object.fromEntries(results.map((v) => [v.marathon_id, v.slug])) });
  })
  .post("/votes", async (c) => {
    const req = await body(c, voteSchema);
    await settle(c.env.DB);
    // Eligibility and the deadline are checked inside the write.
    const { meta } = await c.env.DB.prepare(
      `INSERT INTO marathon_votes (marathon_id, user_id, project_id, voted_at)
       SELECT m.id, ?2, p.id, ?4 FROM marathons m, projects p
       WHERE m.id = ?1 AND m.cancelled = 0 AND m.vote_closes_at > ?4
         AND p.slug = ?3 AND p.status = 'approved' AND p.marathon_ready = 1
       ON CONFLICT (marathon_id, user_id) DO UPDATE SET project_id = excluded.project_id, voted_at = excluded.voted_at`,
    )
      .bind(req.marathon_id, c.get("user").id, req.project, now())
      .run();
    if (!meta.changes) throw new ApiError(409, "vote_closed", "Voting is closed or that project is not taking part.");
    return c.json({ ok: true });
  })
  // The contributor's own run, polled while they watch. Every part is an index range over their
  // own rows: 20 claims, what those hold, and submissions after `from`.
  .get("/run", async (c) => {
    const q = runSchema.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, "invalid");
    const { since, from } = q.data;
    const db = c.env.DB, id = c.get("user").id, t = now();
    const [claims, first, held, submissions, last] = await db.batch<Record<string, unknown>>([
      db.prepare(
        `SELECT x.id, x.project_id, x.created_at, x.expires_at, x.model, x.effort, x.agent,
                COALESCE(x.heartbeat_at, x.created_at) AS seen_at,
                -- Ran out by itself while still holding work: nobody released it.
                x.expires_at <= ?3 AND x.expires_at >= MIN(COALESCE(x.heartbeat_at, x.created_at) + ?4, x.hard_expires_at)
                  AND EXISTS (SELECT 1 FROM tasks k WHERE k.claim_id = x.id AND k.state = 'open') AS lapsed
         FROM claims x WHERE x.user_id = ?1 AND x.created_at >= ?2 ORDER BY x.created_at DESC, x.rowid DESC LIMIT 20`,
      ).bind(id, since, t, LIMITS.leaseSeconds),
      db.prepare("SELECT MIN(created_at) AS at FROM claims WHERE user_id = ? AND created_at >= ?").bind(id, since),
      db.prepare(
        `SELECT k.fid, k.size, k.project_id FROM claims x CROSS JOIN tasks k ON k.claim_id = x.id
         WHERE x.user_id = ?1 AND x.created_at >= MAX(?2, ?3 - ?4) AND x.expires_at > ?3 AND k.state = 'open'
         ORDER BY x.created_at, k.size, k.fid`,
      ).bind(id, since, t, LIMITS.leaseMaxSeconds),
      db.prepare(
        `SELECT id, fid, size, project_id, status, match_revision IS NOT NULL AS built, pr_number, created_at FROM submissions
         WHERE user_id = ?1 AND status IN ('reported','verified','accepted','rejected','expired') AND id > ?2 AND created_at >= ?3
         ORDER BY id LIMIT ?4`,
      ).bind(id, from ?? 0, from === undefined ? since : 0, LIMITS.runPage),
      db.prepare("SELECT MAX(id) AS id FROM submissions"),
    ]);
    const subs = submissions!.results, more = subs.length === LIMITS.runPage;
    const ids = [...new Set([...claims!.results, ...subs].map((r) => r.project_id))];
    const { results: projects } = await db
      .prepare("SELECT id, slug, name, repo_full_name AS repo FROM projects WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(ids)).all();
    return c.json({
      now: t, started_at: first!.results[0]?.at ?? null, claims: claims!.results, held: held!.results, submissions: subs, projects,
      more, cursor: Number((more ? subs.at(-1)!.id : last!.results[0]?.id) ?? 0),
    });
  })
  .get("/stats", async (c) => {
    const db = c.env.DB;
    const id = c.get("user").id;
    const [totals, pending, recent, accepted, shares, marathons] = await db.batch([
      db.prepare(
        `SELECT COUNT(*) AS functions, COALESCE(SUM(size), 0) AS bytes, COUNT(DISTINCT project_id) AS projects,
                COUNT(DISTINCT project_id || '#' || pr_number) AS prs, COALESCE(SUM(breakthrough), 0) AS breakthroughs
         FROM submissions WHERE user_id = ? AND status = 'accepted'`,
      ).bind(id),
      db.prepare("SELECT COUNT(*) AS functions, COALESCE(SUM(size), 0) AS bytes FROM submissions WHERE user_id = ? AND status IN ('reported','verified')").bind(id),
      db.prepare(
        `SELECT p.slug AS project, p.name AS project_name, s.size, s.status, s.breakthrough, COALESCE(s.accepted_at, s.updated_at) AS at
         FROM submissions s JOIN projects p ON p.id = s.project_id WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 20`,
      ).bind(id),
      // Every accepted match with its date, so one request serves all time spans.
      db.prepare(
        `SELECT project_id, size, pr_number, breakthrough, accepted_at FROM submissions
         WHERE user_id = ? AND status = 'accepted' ORDER BY id DESC LIMIT ?`,
      ).bind(id, LIMITS.personalHistory),
      db.prepare(SHARES).bind(id),
      db.prepare(
        `SELECT m.id, m.starts_at, p.name AS project_name, p.slug AS project,
                (SELECT COUNT(*) FROM submissions s WHERE s.marathon_id = m.id AND s.user_id = ?1 AND s.status = 'accepted') AS functions
         FROM marathons m JOIN projects p ON p.id = m.winner_project_id
         WHERE m.id IN (SELECT marathon_id FROM claims WHERE user_id = ?1 AND marathon_id IS NOT NULL)
         ORDER BY m.starts_at DESC`,
      ).bind(id),
    ]);
    return c.json({ totals: totals!.results[0], pending: pending!.results[0], recent: recent!.results, accepted: accepted!.results,
      shares: (shares!.results as Record<string, unknown>[]).map(share), marathons: marathons!.results });
  })
  .post("/profile", async (c) => {
    const { public_profile } = await body(c, z.strictObject({ public_profile: z.boolean() }));
    await c.env.DB.prepare("UPDATE users SET public_profile = ? WHERE id = ?").bind(public_profile ? 1 : 0, c.get("user").id).run();
    return c.json({ ok: true });
  })
  .get("/tokens", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT t.id, t.kind, t.label, t.created_at, t.expires_at, p.slug AS project FROM tokens t
       LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.user_id = ? AND t.revoked_at IS NULL AND t.expires_at > ? ORDER BY t.id DESC`,
    )
      .bind(c.get("user").id, now())
      .all();
    return c.json({ tokens: results });
  })
  .post("/tokens", async (c) => {
    const input = await body(c, tokenSchema);
    let projectId: number | null = null;
    if (input.project) {
      projectId = await c.env.DB.prepare("SELECT id FROM projects WHERE slug = ? AND status = 'approved'")
        .bind(input.project)
        .first<number>("id");
      if (projectId === null) throw new ApiError(404, "unknown_project");
    }
    return c.json(await mintToken(c.env.DB, "agent", c.get("user").id, projectId, input.label, input.days));
  })
  .delete("/tokens/:id", async (c) => {
    await c.env.DB.prepare("UPDATE tokens SET revoked_at = ? WHERE id = ? AND user_id = ?")
      .bind(now(), Number(c.req.param("id")), c.get("user").id)
      .run();
    return c.json({ ok: true });
  })
  .get("/export", async (c) => {
    const db = c.env.DB;
    const id = c.get("user").id;
    const [user, submissions, attempts, follows, votes] = await db.batch([
      db.prepare("SELECT github_id, login, created_at FROM users WHERE id = ?").bind(id),
      db.prepare("SELECT * FROM submissions WHERE user_id = ? ORDER BY id DESC LIMIT 5000").bind(id),
      db.prepare("SELECT * FROM attempts WHERE user_id = ? ORDER BY id DESC LIMIT 5000").bind(id),
      db.prepare("SELECT kind, value FROM follows WHERE user_id = ?").bind(id),
      db.prepare("SELECT marathon_id, project_id, voted_at FROM marathon_votes WHERE user_id = ?").bind(id),
    ]);
    return c.json({ user: user!.results[0], submissions: submissions!.results, attempts: attempts!.results, follows: follows!.results, votes: votes!.results });
  })
  .delete("/", async (c) => {
    const db = c.env.DB;
    const id = c.get("user").id;
    // Contribution facts stay for project statistics, detached from any identity.
    await db.batch([
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
      db.prepare("DELETE FROM tokens WHERE user_id = ?").bind(id),
      db.prepare("DELETE FROM follows WHERE user_id = ?").bind(id),
      db.prepare("DELETE FROM marathon_votes WHERE user_id = ?").bind(id),
      db.prepare("UPDATE claims SET expires_at = ?1 WHERE user_id = ?2 AND expires_at > ?1").bind(now(), id),
      db.prepare("UPDATE projects SET status = 'suspended', review_note = 'Maintainer account deleted.' WHERE maintainer_id = ?").bind(id),
      db.prepare(
        `UPDATE tasks SET state = 'open' WHERE state = 'submitted' AND (project_id, fid) IN
           (SELECT project_id, fid FROM submissions WHERE user_id = ? AND status IN ('reported','verified'))`,
      ).bind(id),
      db.prepare("UPDATE submissions SET status = 'rejected' WHERE user_id = ? AND status IN ('reported','verified')").bind(id),
      db.prepare("UPDATE users SET github_id = -id, login = 'deleted-' || id, avatar_url = NULL, public_profile = 0 WHERE id = ?").bind(id),
    ]);
    await audit(db, id, "account_deleted", String(id));
    return c.json({ ok: true });
  });
