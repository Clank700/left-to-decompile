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
  agent?: string;
  /** Exact tiers wanted, on top of the range. */
  tiers?: number[];
  /** Set while claiming for a running marathon, which also raises the project's ceiling. */
  marathonId?: number;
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

  const expires = t + LIMITS.leaseSeconds;
  const results = await db.batch<ClaimedTask>([
    db
      .prepare(
        `INSERT INTO claims (id, user_id, project_id, model, effort, created_at, expires_at, hard_expires_at, agent, marathon_id)
         SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?10,?11
         WHERE (SELECT COUNT(*) FROM claims WHERE user_id = ?2 AND created_at > ?6 - 86400) < ?9`,
      )
      .bind(id, req.userId, req.projectId, req.model ?? null, req.effort ?? null, t, expires, t + LIMITS.leaseMaxSeconds,
        LIMITS.userClaimsPerDay, req.agent ?? null, req.marathonId ?? null),
    db
      .prepare(
        `UPDATE tasks SET claim_id = ?1
         WHERE project_id = ?2 AND fid IN (
           SELECT c.fid FROM tasks c
           WHERE c.project_id = ?2 AND c.state = 'open' AND c.tier BETWEEN ?3 AND ?4
             AND (?10 IS NULL OR c.tier IN (SELECT value FROM json_each(?10)))
             AND (c.claim_id IS NULL OR NOT EXISTS
                   (SELECT 1 FROM claims x WHERE x.id = c.claim_id AND x.expires_at > ?5))
             AND (SELECT p.lock_unit FROM projects p WHERE p.id = ?2 AND p.status = 'approved' AND p.paused = 0) IS NOT NULL
             AND ((SELECT p.lock_unit FROM projects p WHERE p.id = ?2) = 0 OR NOT EXISTS
                   (SELECT 1 FROM claims x JOIN tasks o ON o.claim_id = x.id
                    WHERE x.project_id = ?2 AND x.expires_at > ?5 AND o.unit = c.unit))
             -- Never re-offer a version this contributor already failed or reported.
             AND NOT EXISTS (SELECT 1 FROM attempts a
                    WHERE a.project_id = ?2 AND a.fid = c.fid AND a.user_id = ?6
                      AND a.fingerprint = c.fingerprint AND a.outcome != 'released')
             -- Written to match the submissions_live partial index exactly.
             AND NOT EXISTS (SELECT 1 FROM submissions s
                    WHERE s.project_id = ?2 AND s.fid = c.fid AND s.fingerprint = c.fingerprint
                      AND s.status IN ('reported','verified','accepted') AND s.superseded = 0)
           ORDER BY c.tier, c.size, c.fid
           LIMIT MAX(0, MIN(
             ?7,
             ?8 - (SELECT COUNT(*) FROM claims x JOIN tasks o ON o.claim_id = x.id
                   WHERE x.user_id = ?6 AND x.created_at > ?5 - ?11 AND x.expires_at > ?5),
             ?9 - (SELECT COUNT(*) FROM submissions s
                   WHERE s.user_id = ?6 AND s.status IN ('reported','verified') AND s.pr_number IS NULL),
             -- Nobody can sit on most of a project by linking pull requests nobody will merge.
             MAX(?13, (SELECT COALESCE(json_extract(p.stats_json, '$.total') - json_extract(p.stats_json, '$.matched'), 0) / 4
                       FROM projects p WHERE p.id = ?2))
               - (SELECT COUNT(*) FROM submissions s
                  WHERE s.user_id = ?6 AND s.status IN ('reported','verified') AND s.project_id = ?2)
               -- Functions already reserved will become pending, so they count now.
               - (SELECT COUNT(*) FROM claims x JOIN tasks o ON o.claim_id = x.id
                  WHERE x.user_id = ?6 AND x.project_id = ?2 AND x.expires_at > ?5),
             MIN(500, ?12 * COALESCE((SELECT p.max_active_tasks FROM projects p WHERE p.id = ?2), 0))
               - (SELECT COUNT(*) FROM claims x JOIN tasks o ON o.claim_id = x.id
                  WHERE x.project_id = ?2 AND x.expires_at > ?5)
           ))
         ) AND EXISTS (SELECT 1 FROM claims WHERE id = ?1)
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
        LIMITS.userUnlinkedSubmissions,
        req.tiers ? JSON.stringify(req.tiers) : null,
        LIMITS.leaseMaxSeconds,
        req.marathonId ? 4 : 1,
        LIMITS.pendingPerProjectFloor,
      ),
  ]);

  if (!results[0]!.meta.changes)
    throw new ApiError(429, "daily_claim_limit", "Daily claim limit reached; try again tomorrow.");
  const tasks = results[1]!.results;
  if (tasks.length === 0) {
    // The row stays, already expired, so empty requests still count against the daily limit.
    await db.prepare("UPDATE claims SET expires_at = ?, marathon_id = NULL WHERE id = ?").bind(t, id).run();
    return null;
  }
  return { claim_id: id, expires_at: expires, lease_seconds: LIMITS.leaseSeconds, tasks };
}

/**
 * Extend live leases. A lapsed lease is never revived: its tasks may be taken.
 * Beats within five minutes of the last one write nothing.
 */
export async function heartbeat(db: D1Database, userId: number, claimIds: string[], scope: number | null) {
  const t = now();
  const ids = JSON.stringify(claimIds);
  const mine = `user_id = ?1 AND expires_at > ?2 AND id IN (SELECT value FROM json_each(?3))
                AND (?4 IS NULL OR project_id = ?4)`;
  const [, live] = await db.batch<{ id: string; expires_at: number }>([
    db
      .prepare(
        `UPDATE claims SET expires_at = MIN(?2 + ?5, hard_expires_at), heartbeat_at = ?2
         WHERE ${mine} AND (heartbeat_at IS NULL OR heartbeat_at <= ?2 - 300)`,
      )
      .bind(userId, t, ids, scope, LIMITS.leaseSeconds),
    db.prepare(`SELECT id, expires_at FROM claims WHERE ${mine}`).bind(userId, t, ids, scope),
  ]);
  return live!.results;
}

export async function release(db: D1Database, userId: number, claimIds: string[], scope: number | null) {
  const { meta } = await db
    .prepare(
      `UPDATE claims SET expires_at = ?1 WHERE user_id = ?2 AND expires_at > ?1
         AND id IN (SELECT value FROM json_each(?3)) AND (?4 IS NULL OR project_id = ?4)`,
    )
    .bind(now(), userId, JSON.stringify(claimIds), scope)
    .run();
  return meta.changes;
}
