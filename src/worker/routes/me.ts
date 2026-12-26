import { Hono } from "hono";
import { z } from "zod";
import { LIMITS, tokenSchema } from "../../shared/protocol";
import { requireUser } from "../auth";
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
  if ((live ?? 0) >= LIMITS.tokensPerUser) throw new ApiError(429, "too_many_tokens", "Revoke an unused token first.");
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
  .get("/", (c) => {
    const u = c.get("user");
    return c.json({ login: u.login, avatar_url: u.avatar_url, public_profile: Boolean(u.public_profile), admin: isAdmin(c.env, u) });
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
    const [user, submissions, attempts] = await db.batch([
      db.prepare("SELECT github_id, login, created_at FROM users WHERE id = ?").bind(id),
      db.prepare("SELECT * FROM submissions WHERE user_id = ? ORDER BY id DESC LIMIT 5000").bind(id),
      db.prepare("SELECT * FROM attempts WHERE user_id = ? ORDER BY id DESC LIMIT 5000").bind(id),
    ]);
    return c.json({ user: user!.results[0], submissions: submissions!.results, attempts: attempts!.results });
  })
  .delete("/", async (c) => {
    const db = c.env.DB;
    const id = c.get("user").id;
    // Contribution facts stay for project statistics, detached from any identity.
    await db.batch([
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
      db.prepare("DELETE FROM tokens WHERE user_id = ?").bind(id),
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
