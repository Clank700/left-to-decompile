import type { z } from "zod";
import { LIMITS, type submitSchema } from "../shared/protocol";
import { ApiError, now } from "./util";

export interface ClaimRow {
  id: string;
  user_id: number;
  project_id: number;
  model: string | null;
  effort: string | null;
  agent: string | null;
  marathon_id: number | null;
  expires_at: number;
}

/** `scope` is the project a restricted agent token is limited to. */
export async function ownClaim(db: D1Database, userId: number, claimId: string, scope: number | null) {
  const claim = await db
    .prepare(
      `SELECT id, user_id, project_id, model, effort, agent, marathon_id, expires_at FROM claims
       WHERE id = ?1 AND user_id = ?2 AND (?3 IS NULL OR project_id = ?3)`,
    )
    .bind(claimId, userId, scope)
    .first<ClaimRow>();
  if (!claim) throw new ApiError(404, "unknown_claim");
  return claim;
}

/**
 * Record what the contributor says happened. A "matched" outcome only creates a
 * contributor-reported submission; credit requires upstream evidence (verify.ts).
 * Lease ownership is checked inside each write, so a concurrent release,
 * reassignment or target change cannot slip in between.
 */
export async function submitResults(db: D1Database, userId: number, req: z.output<typeof submitSchema>, scope: number | null) {
  const claim = await ownClaim(db, userId, req.claim_id, scope);
  const t = now();
  const out: { id: string; status: "recorded" | "already_recorded" | "not_held" }[] = [];
  // ?1 project, ?2 function, ?3 claim, ?4 now
  const held = `FROM tasks k WHERE k.project_id = ?1 AND k.fid = ?2 AND k.claim_id = ?3 AND k.state = 'open'
                AND EXISTS (SELECT 1 FROM claims x WHERE x.id = ?3 AND x.expires_at > ?4)`;

  for (const r of req.results) {
    const key = [claim.project_id, r.id, claim.id, t] as const;
    const attempt = db
      .prepare(
        `INSERT INTO attempts (project_id, fid, fingerprint, user_id, outcome, reason, tier, model, effort,
           duration_s, tokens_in, tokens_out, created_at, agent)
         SELECT ?1, ?2, k.fingerprint, ?5, ?6, ?7, k.tier, ?8, ?9, ?10, ?11, ?12, ?4, ?13 ${held}`,
      )
      .bind(...key, userId, r.outcome, r.reason ?? null, claim.model, claim.effort,
        r.duration_s ?? null, r.tokens_in ?? null, r.tokens_out ?? null, claim.agent);

    let writes: D1PreparedStatement[];
    if (r.outcome === "matched") {
      writes = [
        attempt,
        db
          .prepare(
            `INSERT INTO submissions (project_id, fid, fingerprint, user_id, claim_id, size, tier, tier_version, status,
               model, effort, duration_s, tokens_in, tokens_out, created_at, updated_at, agent, marathon_id)
             SELECT ?1, ?2, k.fingerprint, ?5, ?3, k.size, k.tier, k.tier_version, 'reported', ?6, ?7, ?8, ?9, ?10, ?4, ?4, ?11, ?12
             ${held}
             ON CONFLICT DO NOTHING`,
          )
          .bind(...key, userId, claim.model, claim.effort, r.duration_s ?? null, r.tokens_in ?? null, r.tokens_out ?? null,
            claim.agent, claim.marathon_id),
        db
          .prepare(
            `UPDATE tasks SET state = 'submitted', claim_id = NULL
             WHERE project_id = ?1 AND fid = ?2 AND claim_id = ?3 AND EXISTS
               (SELECT 1 FROM submissions s WHERE s.project_id = ?1 AND s.fid = ?2 AND s.claim_id = ?3 AND s.status = 'reported')`,
          )
          .bind(claim.project_id, r.id, claim.id),
      ];
    } else {
      // A genuine failure raises the difficulty estimate by one tier per two failures.
      const failed = r.outcome === "failed" && (r.reason === "nonmatching" || r.reason === "too_hard") ? 1 : 0;
      writes = [
        attempt,
        db
          .prepare(
            `UPDATE tasks SET claim_id = NULL, fails = CAST(fails + ?5 AS INTEGER),
               tier = COALESCE(tier_override, MIN(6, base_tier + CAST((fails + ?5) / 2 AS INTEGER)))
             WHERE project_id = ?1 AND fid = ?2 AND claim_id = ?3 AND state = 'open'
               AND EXISTS (SELECT 1 FROM claims x WHERE x.id = ?3 AND x.expires_at > ?4)`,
          )
          .bind(...key, failed),
      ];
    }
    const results = await db.batch(writes);
    if (results.at(-1)!.meta.changes) {
      out.push({ id: r.id, status: "recorded" });
      continue;
    }
    const prior = await db
      .prepare(
        `SELECT 1 FROM attempts WHERE project_id = ? AND fid = ? AND user_id = ? AND outcome = ?
           AND created_at >= (SELECT created_at FROM claims WHERE id = ?)`,
      )
      .bind(claim.project_id, r.id, userId, r.outcome, claim.id)
      .first();
    out.push({ id: r.id, status: prior ? "already_recorded" : "not_held" });
  }
  return out;
}

/** Store an already validated PR number on a claim's pending submissions. */
export async function linkPr(db: D1Database, claim: ClaimRow, pr: number) {
  const { meta } = await db
    .prepare(
      `UPDATE submissions SET pr_number = ?, updated_at = ?
       WHERE project_id = ? AND status IN ('reported','verified') AND pr_number IS NULL
         AND claim_id = ? AND user_id = ?`,
    )
    .bind(pr, now(), claim.project_id, claim.id, claim.user_id)
    .run();
  return meta.changes;
}

/** Bound every pending state: unproven reports free their task, stale reviews lapse. */
export async function expireSubmissions(db: D1Database) {
  const t = now();
  const stale = `status IN ('reported','verified') AND
    ((status = 'reported' AND pr_number IS NULL AND created_at < ?1) OR created_at < ?2)`;
  const cutoffs = [t - LIMITS.unlinkedSubmissionSeconds, t - LIMITS.linkedSubmissionSeconds] as const;
  await db.batch([
    db
      .prepare(
        `UPDATE tasks SET state = 'open' WHERE state = 'submitted' AND (project_id, fid) IN
           (SELECT project_id, fid FROM submissions WHERE ${stale})`,
      )
      .bind(...cutoffs),
    db.prepare(`UPDATE submissions SET status = 'expired', updated_at = ?3 WHERE ${stale}`).bind(...cutoffs, t),
  ]);
}

/** Reject live submissions and, if nothing upstream matched them, reopen the tasks. */
export async function rejectSubmissions(db: D1Database, ids: number[]) {
  const t = now(), list = JSON.stringify(ids);
  await db.batch([
    db
      .prepare(
        `UPDATE tasks SET state = 'open' WHERE state = 'submitted' AND (project_id, fid) IN
           (SELECT project_id, fid FROM submissions
            WHERE id IN (SELECT value FROM json_each(?)) AND status IN ('reported','verified'))`,
      )
      .bind(list),
    db.prepare(`UPDATE submissions SET status = 'rejected', updated_at = ?
                WHERE id IN (SELECT value FROM json_each(?)) AND status IN ('reported','verified')`)
      .bind(t, list),
  ]);
}
