import { Hono } from "hono";
import { z } from "zod";
import { reviewSchema } from "../../shared/protocol";
import { requireUser } from "../auth";
import { ApiError, audit, body, isAdmin, now, type Ctx } from "../util";

export const adminRoutes = new Hono<Ctx>()
  .use(requireUser)
  .use(async (c, next) => {
    if (!isAdmin(c.env, c.get("user"))) throw new ApiError(403, "not_admin");
    await next();
  })
  .get("/projects", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.slug, p.name, p.summary, p.status, p.legal_basis, p.repo_full_name, p.target, p.compiler,
              p.last_revision, p.stats_json, p.terms_version, p.terms_accepted_at, u.login AS maintainer
       FROM projects p JOIN users u ON u.id = p.maintainer_id
       ORDER BY p.status = 'pending' DESC, p.id DESC LIMIT 200`,
    ).all<Record<string, unknown> & { stats_json: string | null }>();
    return c.json({ projects: results.map(({ stats_json, ...p }) => ({ ...p, stats: stats_json ? JSON.parse(stats_json) : null })) });
  })
  .post("/projects/:slug", async (c) => {
    const req = await body(c, reviewSchema);
    if (req.decision === "approve" && !req.legal_basis)
      throw new ApiError(400, "legal_basis_required", "Approval requires a recorded legal basis.");
    const slug = c.req.param("slug");
    const status = { approve: "approved", reject: "rejected", suspend: "suspended" }[req.decision];
    const { meta } = await c.env.DB.prepare(
      `UPDATE projects SET status = ?1, legal_basis = COALESCE(?2, legal_basis), review_note = ?3,
         instructions_revision = CASE WHEN ?1 = 'approved' THEN last_revision ELSE instructions_revision END
       WHERE slug = ?4`,
    )
      .bind(status, req.legal_basis ?? null, req.note ?? null, slug)
      .run();
    if (!meta.changes) throw new ApiError(404, "unknown_project");
    await audit(c.env.DB, c.get("user").id, `project_${status}`, `${slug} ${req.legal_basis ?? ""}`);
    return c.json({ status });
  })
  .post("/intake", async (c) => {
    const { intake } = await body(c, z.strictObject({ intake: z.enum(["open", "closed"]) }));
    await c.env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'intake'").bind(intake).run();
    await audit(c.env.DB, c.get("user").id, "intake", intake);
    return c.json({ intake });
  })
  .post("/users/:login", async (c) => {
    const { suspended } = await body(c, z.strictObject({ suspended: z.boolean() }));
    const db = c.env.DB;
    const id = await db.prepare("SELECT id FROM users WHERE login = ?").bind(c.req.param("login")).first<number>("id");
    if (id === null) throw new ApiError(404, "unknown_user");
    await db.batch([
      db.prepare("UPDATE users SET suspended = ? WHERE id = ?").bind(suspended ? 1 : 0, id),
      db.prepare("UPDATE claims SET expires_at = ?1 WHERE user_id = ?2 AND expires_at > ?1 AND ?3").bind(now(), id, suspended ? 1 : 0),
    ]);
    await audit(db, c.get("user").id, suspended ? "user_suspended" : "user_restored", c.req.param("login"));
    return c.json({ ok: true });
  })
  .get("/audit", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT actor_id, action, subject, at FROM audit ORDER BY id DESC LIMIT 100").all();
    return c.json({ audit: results });
  });
