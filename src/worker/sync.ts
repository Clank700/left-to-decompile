import { TIER_VERSION, tierForSize, type Report } from "../shared/protocol";
import { ApiError, now } from "./util";

export interface SyncProject {
  id: number;
  target: string;
  sync_committed_at: number | null;
  last_revision: string | null;
}

/**
 * Apply one chunk of an authenticated report. Every statement is set-based and
 * idempotent, and unchanged functions cost no written rows.
 */
export async function applyReport(db: D1Database, project: SyncProject, report: Report, trust: "ci" | "maintainer") {
  if (report.target !== project.target) throw new ApiError(400, "wrong_target", `Project target is ${project.target}`);
  const stale = () => new ApiError(409, "stale_report", "A newer revision has already been synchronised.");
  if (project.sync_committed_at !== null && report.committed_at < project.sync_committed_at) throw stale();

  const ids = new Set<string>();
  for (const f of report.functions) {
    if (ids.has(f.id)) throw new ApiError(400, "duplicate_id", `Duplicate function id ${f.id}`);
    ids.add(f.id);
  }
  if (report.remove.some((id) => ids.has(id))) throw new ApiError(400, "duplicate_id", "An id is both reported and removed.");

  const t = now();
  const fns = JSON.stringify(report.functions.map((f) => ({ ...f, tier: tierForSize(f.size), matched: f.matched ? 1 : 0 })));
  const removed = JSON.stringify(report.remove);

  // Every write below is conditional on this report still being the newest one.
  const current = (rev: string) => `EXISTS (SELECT 1 FROM projects WHERE id = ?1 AND sync_revision = ${rev})`;
  const [mark] = await db.batch([
    db
      .prepare(
        `UPDATE projects SET sync_revision = ?2, sync_committed_at = ?3
         -- A difference only makes sense on the copy it was taken from, or on its own earlier parts.
         WHERE id = ?1 AND (sync_committed_at IS NULL OR sync_committed_at <= ?3)
           AND (sync_revision IS ?4 OR sync_revision = ?2)`,
      )
      .bind(project.id, report.revision, report.committed_at, report.based_on),
    // Accepted credit stays in history, but a regressed function can be repaired.
    db
      .prepare(
        `UPDATE submissions SET superseded = 1, updated_at = ?3
         WHERE project_id = ?1 AND status = 'accepted' AND superseded = 0 AND ${current("?4")} AND EXISTS
           (SELECT 1 FROM json_each(?2) j WHERE j.value->>'id' = submissions.fid AND j.value->>'matched' = 0
              AND j.value->>'fingerprint' = submissions.fingerprint)
           AND EXISTS (SELECT 1 FROM tasks k WHERE k.project_id = ?1 AND k.fid = submissions.fid AND k.state = 'matched')`,
      )
      .bind(project.id, fns, t, report.revision),
    // Submissions whose target changed, vanished or regressed are no longer evidence.
    db
      .prepare(
        `UPDATE submissions SET status = 'rejected', updated_at = ?3
         WHERE project_id = ?1 AND status IN ('reported','verified') AND ${current("?4")} AND EXISTS
           (SELECT 1 FROM json_each(?2) j WHERE j.value->>'id' = submissions.fid
              AND (j.value->>'fingerprint' != submissions.fingerprint
                   OR (submissions.status = 'verified' AND j.value->>'matched' = 0)))`,
      )
      .bind(project.id, fns, t, report.revision),
    db
      .prepare(
        `UPDATE submissions SET status = 'rejected', updated_at = ?3
         WHERE project_id = ?1 AND status IN ('reported','verified') AND ${current("?4")}
           AND fid IN (SELECT value FROM json_each(?2))`,
      )
      .bind(project.id, removed, t, report.revision),
    db
      .prepare(
        `UPDATE submissions SET status = 'verified', verification = ?3, match_revision = ?4, base_revision = ?6, updated_at = ?5
         WHERE project_id = ?1 AND status = 'reported' AND ${current("?4")} AND EXISTS
           (SELECT 1 FROM json_each(?2) j WHERE j.value->>'id' = submissions.fid
              AND j.value->>'fingerprint' = submissions.fingerprint AND j.value->>'matched' = 1)`,
      )
      .bind(project.id, fns, trust, report.revision, t, project.last_revision),
    db
      .prepare(
        `INSERT INTO tasks (project_id, fid, unit, size, base_tier, tier, tier_version, fingerprint, state)
         SELECT ?1, j.value->>'id', j.value->>'unit', j.value->>'size', j.value->>'tier', j.value->>'tier', ?3,
                j.value->>'fingerprint', CASE WHEN j.value->>'matched' = 1 THEN 'matched' ELSE 'open' END
         FROM json_each(?2) j WHERE ${current("?4")}
         ON CONFLICT (project_id, fid) DO UPDATE SET
           unit = excluded.unit,
           size = excluded.size,
           base_tier = excluded.base_tier,
           tier = COALESCE(tasks.tier_override, excluded.base_tier),
           tier_version = excluded.tier_version,
           fingerprint = excluded.fingerprint,
           fails = CASE WHEN tasks.fingerprint != excluded.fingerprint THEN 0 ELSE tasks.fails END,
           claim_id = CASE WHEN tasks.fingerprint != excluded.fingerprint OR excluded.state = 'matched'
                           THEN NULL ELSE tasks.claim_id END,
           state = CASE
             WHEN excluded.state = 'matched' THEN 'matched'
             WHEN tasks.state = 'excluded' THEN 'excluded'
             WHEN tasks.state IN ('matched','removed') OR tasks.fingerprint != excluded.fingerprint THEN 'open'
             ELSE tasks.state END
         WHERE tasks.fingerprint != excluded.fingerprint OR tasks.size != excluded.size OR tasks.unit != excluded.unit
            OR (excluded.state = 'matched' AND tasks.state != 'matched')
            OR (excluded.state = 'open' AND tasks.state IN ('matched','removed'))`,
      )
      .bind(project.id, fns, TIER_VERSION, report.revision),
    db
      .prepare(
        `UPDATE tasks SET state = 'removed', claim_id = NULL
         WHERE project_id = ?1 AND state != 'removed' AND ${current("?3")} AND fid IN (SELECT value FROM json_each(?2))`,
      )
      .bind(project.id, removed, report.revision),
  ]);
  if (!mark!.meta.changes)
    throw new ApiError(409, "stale_index", "The index changed since this report was compared with it. Compare again and resend.");

  if (report.final) await finishSync(db, project.id, report);
}

async function finishSync(db: D1Database, projectId: number, report: Report) {
  const t = now();
  const m = report.meta;
  // ?4 is 0 when the exporter sent no metadata, which leaves the stored values alone.
  const { meta } = await db
    .prepare(
      `UPDATE projects SET last_revision = ?1, last_sync_at = ?2,
         marathon_ready = IIF(?4, ?5, marathon_ready), franchise = IIF(?4, ?6, franchise),
         art_cover = IIF(?4, ?7, art_cover), art_banner = IIF(?4, ?8, art_banner)
       WHERE id = ?3 AND sync_revision = ?1`,
    )
    .bind(report.revision, t, projectId, m ? 1 : 0, m?.marathon ? 1 : 0, m?.franchise ?? null, m?.cover ?? null, m?.banner ?? null)
    .run();
  if (!meta.changes) return;
  await refreshStats(db, projectId);
  await db
    .prepare(
      `INSERT INTO snapshots (project_id, day, total_count, total_bytes, matched_count, matched_bytes)
       SELECT ?1, date(?2, 'unixepoch'), COUNT(*), COALESCE(SUM(size), 0),
              COALESCE(SUM(state = 'matched'), 0), COALESCE(SUM(CASE WHEN state = 'matched' THEN size END), 0)
       FROM tasks WHERE project_id = ?1 AND state != 'removed'
       ON CONFLICT (project_id, day) DO UPDATE SET total_count = excluded.total_count,
         total_bytes = excluded.total_bytes, matched_count = excluded.matched_count,
         matched_bytes = excluded.matched_bytes`,
    )
    .bind(projectId, t)
    .run();
}

export interface ProjectStats {
  total: number;
  total_bytes: number;
  matched: number;
  matched_bytes: number;
  /** Open (unmatched, unsubmitted) tasks in tiers T1..T6, reserved ones included. */
  open_by_tier: number[];
}

/** Recomputed on sync and maintainer edits so public pages never scan the task table. */
export async function refreshStats(db: D1Database, projectId: number) {
  const { results } = await db
    .prepare(
      `SELECT tier, state, COUNT(*) AS n, SUM(size) AS bytes FROM tasks
       WHERE project_id = ? AND state != 'removed' GROUP BY tier, state`,
    )
    .bind(projectId)
    .all<{ tier: number; state: string; n: number; bytes: number }>();
  const stats: ProjectStats = { total: 0, total_bytes: 0, matched: 0, matched_bytes: 0, open_by_tier: [0, 0, 0, 0, 0, 0] };
  for (const r of results) {
    stats.total += r.n;
    stats.total_bytes += r.bytes;
    if (r.state === "matched") {
      stats.matched += r.n;
      stats.matched_bytes += r.bytes;
    }
    if (r.state === "open") stats.open_by_tier[r.tier - 1]! += r.n;
  }
  await db.prepare("UPDATE projects SET stats_json = ? WHERE id = ?").bind(JSON.stringify(stats), projectId).run();
}
