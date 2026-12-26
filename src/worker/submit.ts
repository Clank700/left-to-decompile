import type { z } from "zod";
import { LIMITS, type submitSchema } from "../shared/protocol";
import { ApiError, now } from "./util";

export interface ClaimRow {
  id: string;
  user_id: number;
  project_id: number;
  model: string | null;
  effort: string | null;
  expires_at: number;
}

export async function ownClaim(db: D1Database, userId: number, claimId: string) {
  const claim = await db
    .prepare("SELECT id, user_id, project_id, model, effort, expires_at FROM claims WHERE id = ? AND user_id = ?")
    .bind(claimId, userId)
    .first<ClaimRow>();
  if (!claim) throw new ApiError(404, "unknown_claim");
  return claim;
}

/**
 * Record what the contributor says happened. A "matched" outcome only creates a
 * contributor-reported submission; credit requires upstream evidence (verify.ts).
 */
export async function submitResults(db: D1Database, userId: number, req: z.output<typeof submitSchema>) {
  const claim = await ownClaim(db, userId, req.claim_id);
  const t = now();
  const out: { id: string; status: "recorded" | "already_recorded" | "not_held" }[] = [];

  for (const r of req.results) {
    const task = await db
      .prepare("SELECT fingerprint, size, tier, tier_version, state, claim_id FROM tasks WHERE project_id = ? AND fid = ?")
      .bind(claim.project_id, r.id)
      .first<{ fingerprint: string; size: number; tier: number; tier_version: number; state: string; claim_id: string | null }>();
    const prior = await db
      .prepare("SELECT 1 FROM attempts WHERE project_id = ? AND fid = ? AND user_id = ? AND created_at >= (SELECT created_at FROM claims WHERE id = ?) AND outcome = ?")
      .bind(claim.project_id, r.id, userId, claim.id, r.outcome)
      .first();
    const held = task?.state === "open" && task.claim_id === claim.id && claim.expires_at > t;
    if (!held) {
      out.push({ id: r.id, status: prior ? "already_recorded" : "not_held" });
      continue;
    }

    const attempt = db
      .prepare(
        `INSERT INTO attempts (project_id, fid, user_id, outcome, reason, tier, model, effort, duration_s, tokens_in, tokens_out, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(claim.project_id, r.id, userId, r.outcome, r.reason ?? null, task.tier, claim.model, claim.effort,
        r.duration_s ?? null, r.tokens_in ?? null, r.tokens_out ?? null, t);

    if (r.outcome === "matched") {
      await db.batch([
        attempt,
        db
          .prepare(
            `INSERT INTO submissions (project_id, fid, fingerprint, user_id, claim_id, size, tier, tier_version, status,
               model, effort, duration_s, tokens_in, tokens_out, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,'reported',?,?,?,?,?,?,?)`,
          )
          .bind(claim.project_id, r.id, task.fingerprint, userId, claim.id, task.size, task.tier, task.tier_version,
            claim.model, claim.effort, r.duration_s ?? null, r.tokens_in ?? null, r.tokens_out ?? null, t, t),
        db.prepare("UPDATE tasks SET state = 'submitted', claim_id = NULL WHERE project_id = ? AND fid = ? AND claim_id = ?")
          .bind(claim.project_id, r.id, claim.id),
      ]);
    } else {
      // A genuine failure raises the difficulty estimate by one tier per two failures.
      const failed = r.outcome === "failed" && (r.reason === "nonmatching" || r.reason === "too_hard") ? 1 : 0;
      await db.batch([
        attempt,
        db
          .prepare(
            `UPDATE tasks SET claim_id = NULL, fails = fails + ?4,
               tier = COALESCE(tier_override, MIN(6, base_tier + (fails + ?4) / 2))
             WHERE project_id = ?1 AND fid = ?2 AND claim_id = ?3`,
          )
          .bind(claim.project_id, r.id, claim.id, failed),
      ]);
    }
    out.push({ id: r.id, status: "recorded" });
  }
  return out;
}

export async function linkPr(db: D1Database, userId: number, claimId: string, pr: number) {
  const claim = await ownClaim(db, userId, claimId);
  const { meta } = await db
    .prepare(
      `UPDATE submissions SET pr_number = ?, updated_at = ?
       WHERE claim_id = ? AND user_id = ? AND project_id = ? AND status IN ('reported','verified')`,
    )
    .bind(pr, now(), claim.id, userId, claim.project_id)
    .run();
  return { project_id: claim.project_id, linked: meta.changes };
}

/** Return functions to the pool when a report never turns into upstream evidence. */
export async function expireSubmissions(db: D1Database) {
  const t = now();
  const stale = `status = 'reported' AND ((pr_number IS NULL AND created_at < ?1) OR created_at < ?2)`;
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

/** Reject a live submission and, if nothing upstream matched it, reopen the task. */
export async function rejectSubmission(db: D1Database, id: number) {
  const t = now();
  await db.batch([
    db
      .prepare(
        `UPDATE tasks SET state = 'open' WHERE state = 'submitted' AND (project_id, fid) IN
           (SELECT project_id, fid FROM submissions WHERE id = ? AND status IN ('reported','verified'))`,
      )
      .bind(id),
    db.prepare("UPDATE submissions SET status = 'rejected', updated_at = ? WHERE id = ? AND status IN ('reported','verified')")
      .bind(t, id),
  ]);
}
