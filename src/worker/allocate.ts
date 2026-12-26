import { LIMITS } from "../shared/protocol";
import { ApiError, now } from "./util";

export interface ClaimRequest {
  projectId: number;
  userId: number;
  count: number;
  minTier: number;
  maxTier: number;
  model?: string;
  effort?: string;
}

export interface ClaimedTask {
  id: string;
  unit: string;
  size: number;
  tier: number;
}

/**
 * Reserve up to `count` tasks. Availability and every concurrency limit are
 * evaluated inside the single UPDATE, and D1 runs a batch as one transaction,
 * so concurrent callers cannot receive the same task or overshoot a limit.
 * Expiry is lazy: a lapsed claim frees its tasks without any write.
 */
export async function claimTasks(db: D1Database, req: ClaimRequest) {
  const t = now();
  const id = crypto.randomUUID();

  const recent = await db
    .prepare("SELECT COUNT(*) AS n FROM claims WHERE user_id = ? AND created_at > ?")
    .bind(req.userId, t - 86400)
    .first<number>("n");
  if ((recent ?? 0) >= LIMITS.userClaimsPerDay)
    throw new ApiError(429, "daily_claim_limit", "Daily claim limit reached; try again tomorrow.");

  const expires = t + LIMITS.leaseSeconds;
  const results = await db.batch<ClaimedTask>([
    db
      .prepare(
        `INSERT INTO claims (id, user_id, project_id, model, effort, created_at, expires_at, hard_expires_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      )
      .bind(id, req.userId, req.projectId, req.model ?? null, req.effort ?? null, t, expires, t + LIMITS.leaseMaxSeconds),
    db
      .prepare(
        `UPDATE tasks SET claim_id = ?1
         WHERE project_id = ?2 AND fid IN (
           SELECT c.fid FROM tasks c
           WHERE c.project_id = ?2 AND c.state = 'open' AND c.tier BETWEEN ?3 AND ?4
             AND (c.claim_id IS NULL OR NOT EXISTS
                   (SELECT 1 FROM claims x WHERE x.id = c.claim_id AND x.expires_at > ?5))
             AND (SELECT p.lock_unit FROM projects p WHERE p.id = ?2 AND p.status = 'approved' AND p.paused = 0) IS NOT NULL
             AND ((SELECT p.lock_unit FROM projects p WHERE p.id = ?2) = 0 OR NOT EXISTS
                   (SELECT 1 FROM claims x JOIN tasks o ON o.claim_id = x.id
                    WHERE x.project_id = ?2 AND x.expires_at > ?5 AND o.unit = c.unit))
             AND NOT EXISTS (SELECT 1 FROM attempts a
                    WHERE a.project_id = ?2 AND a.fid = c.fid AND a.user_id = ?6 AND a.outcome = 'failed')
             AND NOT EXISTS (SELECT 1 FROM submissions s
                    WHERE s.project_id = ?2 AND s.fid = c.fid AND s.fingerprint = c.fingerprint
                      AND s.status = 'accepted')
           ORDER BY c.tier, c.size, c.fid
           LIMIT MAX(0, MIN(
             ?7,
             ?8 - (SELECT COUNT(*) FROM claims x JOIN tasks o ON o.claim_id = x.id
                   WHERE x.user_id = ?6 AND x.created_at > ?5 - ?11 AND x.expires_at > ?5),
             ?9 - (SELECT COUNT(*) FROM submissions s
                   WHERE s.user_id = ?6 AND s.status IN ('reported','verified')),
             COALESCE((SELECT p.max_active_tasks FROM projects p WHERE p.id = ?2), 0)
               - (SELECT COUNT(*) FROM claims x JOIN tasks o ON o.claim_id = x.id
                  WHERE x.project_id = ?2 AND x.expires_at > ?5)
           ))
         )
         RETURNING fid AS id, unit, size, tier`,
      )
      .bind(
        id,
        req.projectId,
        req.minTier,
        req.maxTier,
        t,
        req.userId,
        req.count,
        LIMITS.userActiveTasks,
        LIMITS.userPendingSubmissions,
        null,
        LIMITS.leaseMaxSeconds,
      ),
  ]);

  const tasks = results[1]!.results;
  if (tasks.length === 0) {
    await db.prepare("DELETE FROM claims WHERE id = ?").bind(id).run();
    return null;
  }
  return { claim_id: id, expires_at: expires, lease_seconds: LIMITS.leaseSeconds, tasks };
}

/** Extend live leases. A lapsed lease is never revived: its tasks may be taken. */
export async function heartbeat(db: D1Database, userId: number, claimIds: string[]) {
  const t = now();
  const { results } = await db
    .prepare(
      `UPDATE claims SET expires_at = MIN(?1 + ?2, hard_expires_at), heartbeat_at = ?1
       WHERE user_id = ?3 AND expires_at > ?1 AND id IN (SELECT value FROM json_each(?4))
       RETURNING id, expires_at`,
    )
    .bind(t, LIMITS.leaseSeconds, userId, JSON.stringify(claimIds))
    .all<{ id: string; expires_at: number }>();
  return results;
}

export async function release(db: D1Database, userId: number, claimIds: string[]) {
  const { meta } = await db
    .prepare("UPDATE claims SET expires_at = ?1 WHERE user_id = ?2 AND expires_at > ?1 AND id IN (SELECT value FROM json_each(?3))")
    .bind(now(), userId, JSON.stringify(claimIds))
    .run();
  return meta.changes;
}
