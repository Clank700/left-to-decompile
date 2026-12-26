import { Hono, type Context } from "hono";
import { LIMITS, reportSchema } from "../../shared/protocol";
import { bearer } from "../auth";
import { verifyActionsToken, type OidcClaims } from "../github";
import { applyReport } from "../sync";
import { ApiError, body, now, sha256Hex, type Ctx } from "../util";
import { reconcile } from "../verify";

interface Project {
  id: number;
  target: string;
  repo_id: number;
  default_branch: string;
  status: string;
  sync_committed_at: number | null;
  last_revision: string | null;
}

/** Either a maintainer's sync token or a GitHub Actions identity of the registered repository. */
async function authorise(c: Context<Ctx>) {
  const p = await c.env.DB.prepare(
    "SELECT id, target, repo_id, default_branch, status, sync_committed_at, last_revision FROM projects WHERE slug = ?",
  )
    .bind(c.req.param("slug"))
    .first<Project>();
  const token = bearer(c.req.header("authorization"));
  if (!token) throw new ApiError(401, "bad_token");
  if (!p) throw new ApiError(404, "unknown_project");
  if (p.status === "suspended" || p.status === "rejected") throw new ApiError(403, "project_closed");

  if (token.startsWith("ltd_sync_")) {
    const ok = await c.env.DB.prepare(
      `SELECT 1 FROM tokens t JOIN users u ON u.id = t.user_id
       WHERE t.hash = ? AND t.kind = 'sync' AND t.project_id = ? AND t.revoked_at IS NULL AND t.expires_at > ?
         AND u.suspended = 0`,
    )
      .bind(await sha256Hex(token), p.id, now())
      .first();
    if (!ok) throw new ApiError(401, "bad_token");
    return { project: p, claims: null as OidcClaims | null };
  }

  const claims = await verifyActionsToken(token, new URL(c.req.url).origin);
  if (
    claims.repository_id !== String(p.repo_id) ||
    claims.ref !== `refs/heads/${p.default_branch}` ||
    !["push", "workflow_dispatch", "schedule"].includes(claims.event_name)
  )
    throw new ApiError(403, "wrong_workflow", "Reports must come from the registered repository's default branch.");
  return { project: p, claims };
}

async function spendQuota(db: D1Database, p: Project, n: number) {
  const day = new Date().toISOString().slice(0, 10);
  const cap = p.status === "approved" ? LIMITS.syncFunctionsPerDayApproved : LIMITS.syncFunctionsPerDayDraft;
  const { meta } = await db
    .prepare(
      `UPDATE projects SET quota_used = CASE WHEN quota_day = ?1 THEN quota_used ELSE 0 END + ?2, quota_day = ?1
       WHERE id = ?3 AND CASE WHEN quota_day = ?1 THEN quota_used ELSE 0 END + ?2 <= ?4`,
    )
    .bind(day, n, p.id, cap)
    .run();
  if (!meta.changes) throw new ApiError(429, "sync_quota", "Daily synchronisation quota reached; retry after 00:00 UTC.");
}

export const syncRoutes = new Hono<Ctx>()
  .get("/:slug/index", async (c) => {
    const { project } = await authorise(c);
    const after = c.req.query("after") ?? "";
    const [version, rows] = await c.env.DB.batch<Record<string, unknown>>([
      c.env.DB.prepare("SELECT sync_revision FROM projects WHERE id = ?").bind(project.id),
      c.env.DB.prepare(
        `SELECT fid AS id, unit, size, fingerprint, state = 'matched' AS matched FROM tasks
         WHERE project_id = ? AND fid > ? AND state != 'removed' ORDER BY fid LIMIT 1000`,
      ).bind(project.id, after),
    ]);
    const results = rows!.results;
    return c.json({ revision: version!.results[0]!.sync_revision, functions: results, next: results.length === 1000 ? results[999]!.id : null });
  })
  .post("/:slug/report", async (c) => {
    const { project, claims } = await authorise(c);
    const report = await body(c, reportSchema);
    if (claims && claims.sha !== report.revision)
      throw new ApiError(400, "wrong_revision", "Report revision differs from the workflow commit.");
    await spendQuota(c.env.DB, project, LIMITS.syncRequestCost + report.functions.length + report.remove.length);
    await applyReport(c.env.DB, project, report, claims ? "ci" : "maintainer");
    if (report.final && project.status === "approved") await reconcile(c.env, project.id);
    return c.json({ ok: true, applied: report.functions.length, removed: report.remove.length });
  });
