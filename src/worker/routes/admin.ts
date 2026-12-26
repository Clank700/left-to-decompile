import { Hono } from "hono";
import { z } from "zod";
import { MARATHON_SECONDS, marathonSchema, reviewSchema } from "../../shared/protocol";
import { requireUser } from "../auth";
import { delist } from "../delist";
import { ApiError, audit, body, isAdmin, now, type Ctx } from "../util";

export const adminRoutes = new Hono<Ctx>()
  .use(requireUser)
  .use(async (c, next) => {
    if (!isAdmin(c.env, c.get("user"))) throw new ApiError(403, "not_admin");
    await next();
  })
  .get("/projects", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.slug, p.name, p.summary, p.status, p.removed_at, COALESCE(p.basis, p.legal_basis) AS legal_basis, p.repo_full_name, p.target, p.compiler,
              p.last_revision, p.stats_json, p.marathon_ready, p.art_cover, p.art_banner, p.art_json, p.terms_version, p.terms_accepted_at, u.login AS maintainer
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
    if (req.decision === "suspend") {
      const id = await c.env.DB.prepare("SELECT id FROM projects WHERE slug = ?").bind(slug).first<number>("id");
      if (id === null) throw new ApiError(404, "unknown_project");
      await delist(c.env.DB, id, "admin", req.note);
      await audit(c.env.DB, c.get("user").id, "project_suspended", slug);
      return c.json({ status: "suspended" });
    }
    const status = { approve: "approved", reject: "rejected" }[req.decision];
    const { meta } = await c.env.DB.prepare(
      `UPDATE projects SET status = ?1, basis = COALESCE(?2, basis), review_note = ?3,
         instructions_revision = CASE WHEN ?1 = 'approved' THEN last_revision ELSE instructions_revision END,
         -- Only art an admin has seen is shown; approving again picks up newer files.
         art_json = CASE WHEN ?1 = 'approved'
           THEN json_object('revision', last_revision, 'cover', art_cover, 'banner', art_banner) ELSE art_json END
       WHERE slug = ?4 AND removed_at IS NULL AND (?1 != 'approved' OR last_revision IS ?5 OR (?5 IS NULL AND art_cover IS NULL AND art_banner IS NULL))`,
    )
      .bind(status, req.legal_basis ?? null, req.note ?? null, slug, req.revision ?? null)
      .run();
    if (!meta.changes) {
      if (!(await c.env.DB.prepare("SELECT 1 FROM projects WHERE slug = ?").bind(slug).first())) throw new ApiError(404, "unknown_project");
      throw new ApiError(409, "changed_since_review", "The project synced again or its maintainer removed it. Reload and look once more.");
    }
    await audit(c.env.DB, c.get("user").id, `project_${status}`, `${slug} ${req.legal_basis ?? ""}`);
    return c.json({ status });
  })
  .get("/marathons", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT m.id, m.starts_at, m.ends_at, m.vote_closes_at, m.cancelled, p.slug AS winner,
              (SELECT COUNT(*) FROM marathon_votes v WHERE v.marathon_id = m.id) AS votes
       FROM marathons m LEFT JOIN projects p ON p.id = m.winner_project_id ORDER BY m.starts_at DESC LIMIT 50`,
    ).all();
    return c.json({ marathons: results });
  })
  .post("/marathons", async (c) => {
    const req = await body(c, marathonSchema);
    const ends = req.starts_at + MARATHON_SECONDS;
    if (req.vote_closes_at <= now() || req.vote_closes_at > req.starts_at)
      throw new ApiError(400, "invalid", "Voting must close in the future and no later than the start.");
    const id = await c.env.DB.prepare(
      `INSERT INTO marathons (starts_at, ends_at, vote_closes_at, created_at)
       SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM marathons WHERE cancelled = 0 AND starts_at < ?2 AND ends_at > ?1)
       RETURNING id`,
    )
      .bind(req.starts_at, ends, req.vote_closes_at, now())
      .first<number>("id");
    if (id === null) throw new ApiError(409, "overlap", "Another marathon already covers that time.");
    await audit(c.env.DB, c.get("user").id, "marathon_created", String(id));
    return c.json({ id }, 201);
  })
  .post("/marathons/:id/cancel", async (c) => {
    await c.env.DB.prepare("UPDATE marathons SET cancelled = 1 WHERE id = ? AND ends_at > ?")
      .bind(Number(c.req.param("id")), now())
      .run();
    await audit(c.env.DB, c.get("user").id, "marathon_cancelled", c.req.param("id"));
    return c.json({ ok: true });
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
