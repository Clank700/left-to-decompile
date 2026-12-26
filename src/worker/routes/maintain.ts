import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import {
  decisionSchema,
  LIMITS,
  projectSettingsSchema,
  registerSchema,
  syncTokenSchema,
  taskAdminSchema,
  TERMS_VERSION,
} from "../../shared/protocol";
import { githubToken, requireUser, sessionCookie } from "../auth";
import { gh, type Repo } from "../github";
import { rejectSubmission } from "../submit";
import { refreshStats, type ProjectStats } from "../sync";
import { ApiError, audit, body, now, type Ctx } from "../util";
import { accept, reconcile } from "../verify";
import { mintToken } from "./me";

interface Owned {
  id: number;
  slug: string;
  status: string;
  repo_id: number;
  repo_full_name: string;
  last_revision: string | null;
  stats_json: string | null;
}

async function owned(c: Context<Ctx>) {
  const p = await c.env.DB.prepare(
    "SELECT id, slug, status, repo_id, repo_full_name, last_revision, stats_json FROM projects WHERE slug = ? AND maintainer_id = ?",
  )
    .bind(c.req.param("slug"), c.get("user").id)
    .first<Owned>();
  if (!p) throw new ApiError(404, "unknown_project");
  return p;
}

/** Current administration of this exact repository, not just of its name. */
async function adminRepo(c: Context<Ctx>, fullName: string, repoId?: number) {
  const token = await githubToken(c.env, getCookie(c, sessionCookie(c.req.url))!);
  const repo = await gh<Repo>(c.env, `/repos/${fullName}`, token);
  if (!repo.permissions?.admin) throw new ApiError(403, "not_repo_admin", "You must be an administrator of that repository.");
  if (repoId !== undefined && repo.id !== repoId)
    throw new ApiError(403, "not_repo_admin", "That name now belongs to a different repository.");
  if (repo.private) throw new ApiError(400, "private_repo", "Only public repositories are supported.");
  return repo;
}

/** Technical admission criteria. Admins may approve exceptions; legal basis is separate. */
export function eligibility(stats: ProjectStats | null, pushedAt: string, synced: boolean) {
  const matched = stats?.total_bytes ? stats.matched_bytes / stats.total_bytes : 0;
  return {
    synced,
    matched_fraction: matched,
    mature_enough: matched >= 0.1,
    recently_active: Date.now() - Date.parse(pushedAt) < 30 * 86400_000,
  };
}

export const maintainRoutes = new Hono<Ctx>()
  .use(requireUser)
  .get("/projects", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT slug, name, status, review_note, paused, lock_unit, max_active_tasks, repo_full_name, target,
              last_revision, last_sync_at, stats_json, marathon_ready, franchise, art_cover, art_banner
       FROM projects WHERE maintainer_id = ? ORDER BY id`,
    )
      .bind(c.get("user").id)
      .all<Record<string, unknown> & { stats_json: string | null }>();
    return c.json({ projects: results.map(({ stats_json, ...p }) => ({ ...p, stats: stats_json ? JSON.parse(stats_json) : null })) });
  })
  .post("/projects", async (c) => {
    const input = await body(c, registerSchema);
    const db = c.env.DB;
    const user = c.get("user");
    const count = await db.prepare("SELECT COUNT(*) AS n FROM projects WHERE maintainer_id = ?").bind(user.id).first<number>("n");
    if ((count ?? 0) >= LIMITS.projectsPerMaintainer) throw new ApiError(429, "too_many_projects");
    const repo = await adminRepo(c, input.repo);
    const clash = await db
      .prepare("SELECT 1 FROM projects WHERE slug = ? OR (repo_id = ? AND target = ?)")
      .bind(input.slug, repo.id, input.target)
      .first();
    if (clash) throw new ApiError(409, "already_registered", "That slug or repository target is already registered.");
    await db
      .prepare(
        `INSERT INTO projects (slug, name, summary, repo_id, repo_full_name, default_branch, target, platform, arch,
           compiler, maintainer_id, terms_version, terms_accepted_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(input.slug, input.name, input.summary, repo.id, repo.full_name, repo.default_branch, input.target,
        input.platform, input.arch, input.compiler, user.id, TERMS_VERSION, now(), now())
      .run();
    await audit(db, user.id, "project_registered", `${input.slug} ${repo.full_name} terms=${TERMS_VERSION}`);
    return c.json({ slug: input.slug }, 201);
  })
  .post("/projects/:slug/submit", async (c) => {
    const p = await owned(c);
    if (p.status !== "draft" && p.status !== "rejected") throw new ApiError(409, "not_submittable");
    const repo = await adminRepo(c, p.repo_full_name, p.repo_id);
    if (!p.last_revision) throw new ApiError(409, "not_synced", "Send a complete synchronisation report first.");
    await c.env.DB.prepare("UPDATE projects SET status = 'pending' WHERE id = ?").bind(p.id).run();
    await audit(c.env.DB, c.get("user").id, "project_submitted", p.slug);
    return c.json({ eligibility: eligibility(p.stats_json ? JSON.parse(p.stats_json) : null, repo.pushed_at, true) });
  })
  .post("/projects/:slug/settings", async (c) => {
    const p = await owned(c);
    const s = await body(c, projectSettingsSchema);
    await c.env.DB.prepare(
      `UPDATE projects SET paused = COALESCE(?, paused), lock_unit = COALESCE(?, lock_unit),
         max_active_tasks = COALESCE(?, max_active_tasks) WHERE id = ?`,
    )
      .bind(s.paused === undefined ? null : Number(s.paused), s.lock_unit === undefined ? null : Number(s.lock_unit),
        s.max_active_tasks ?? null, p.id)
      .run();
    await audit(c.env.DB, c.get("user").id, "project_settings", `${p.slug} ${JSON.stringify(s)}`);
    return c.json({ ok: true });
  })
  .post("/projects/:slug/sync-token", async (c) => {
    const p = await owned(c);
    const { label } = await body(c, syncTokenSchema);
    // Re-check admin rights before handing out a credential that can attest matches.
    await adminRepo(c, p.repo_full_name, p.repo_id);
    await audit(c.env.DB, c.get("user").id, "sync_token", p.slug);
    return c.json(await mintToken(c.env.DB, "sync", c.get("user").id, p.id, label, LIMITS.syncTokenDays));
  })
  .post("/projects/:slug/tasks", async (c) => {
    const p = await owned(c);
    const req = await body(c, taskAdminSchema);
    const ids = JSON.stringify(req.ids);
    const sql = {
      exclude: "state = 'excluded', claim_id = NULL",
      include: "state = 'open'",
      set_tier: "tier_override = ?3, tier = COALESCE(?3, base_tier)",
    }[req.action];
    const from = { exclude: "state = 'open'", include: "state = 'excluded'", set_tier: "state != 'removed'" }[req.action];
    const stmt = c.env.DB.prepare(
      `UPDATE tasks SET ${sql} WHERE project_id = ?1 AND fid IN (SELECT value FROM json_each(?2)) AND ${from}`,
    );
    const { meta } = await (req.action === "set_tier" ? stmt.bind(p.id, ids, req.tier ?? null) : stmt.bind(p.id, ids)).run();
    if (meta.changes) await refreshStats(c.env.DB, p.id);
    await audit(c.env.DB, c.get("user").id, `tasks_${req.action}`, `${p.slug} n=${meta.changes}`);
    return c.json({ changed: meta.changes });
  })
  .get("/projects/:slug/submissions", async (c) => {
    const p = await owned(c);
    const { results } = await c.env.DB.prepare(
      `SELECT s.id, s.fid, s.unit, s.size, s.tier, s.status, s.verification, s.pr_number, s.claim_id, s.created_at, u.login
       FROM (SELECT s.*, t.unit FROM submissions s JOIN tasks t ON t.project_id = s.project_id AND t.fid = s.fid
             WHERE s.project_id = ? AND s.status IN ('reported','verified')) s
       JOIN users u ON u.id = s.user_id ORDER BY s.id LIMIT 200`,
    )
      .bind(p.id)
      .all();
    return c.json({ submissions: results, repository: p.repo_full_name });
  })
  .post("/projects/:slug/submissions/:id", async (c) => {
    const p = await owned(c);
    const { decision } = await body(c, decisionSchema);
    const s = await c.env.DB.prepare(
      "SELECT id, user_id FROM submissions WHERE id = ? AND project_id = ? AND status IN ('reported','verified')",
    )
      .bind(Number(c.req.param("id")), p.id)
      .first<{ id: number; user_id: number }>();
    if (!s) throw new ApiError(404, "unknown_submission");
    if (decision === "reject") await rejectSubmission(c.env.DB, s.id);
    else {
      if (p.status !== "approved") throw new ApiError(409, "not_approved");
      await adminRepo(c, p.repo_full_name, p.repo_id);
      await accept(c.env.DB, s.id, "maintainer", s.user_id === c.get("user").id);
      await refreshStats(c.env.DB, p.id);
    }
    await audit(c.env.DB, c.get("user").id, `submission_${decision}`, `${p.slug} ${s.id}`);
    return c.json({ ok: true });
  })
  .post("/projects/:slug/reconcile", async (c) => {
    const p = await owned(c);
    return c.json(await reconcile(c.env, p.id));
  });
