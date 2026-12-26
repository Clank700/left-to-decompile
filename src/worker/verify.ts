import { gh, type Pull } from "./github";
import { rejectSubmission } from "./submit";
import { ApiError, now, type Env } from "./util";

/** Automatic acceptance requires the PR body to name the claim it completes. */
export const claimMarker = (claimId: string) => `LTD-Claim: ${claimId}`;

interface Candidate {
  id: number;
  claim_id: string;
  pr_number: number;
  status: "reported" | "verified";
  github_id: number;
  user_id: number;
  repo_full_name: string;
  repo_id: number;
  default_branch: string;
  last_revision: string | null;
  maintainer_id: number;
}

/**
 * Turn verified submissions into accepted credit using upstream evidence:
 *   1. an authenticated report matched the function on the default branch, and
 *   2. the linked PR merged there, was opened by this contributor, names the
 *      claim, and its merge commit is contained in the reported revision.
 * Bounded so one call stays inside the free plan's subrequest limit.
 */
export async function reconcile(env: Env, projectId?: number, maxPulls = 8) {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.claim_id, s.pr_number, s.status, u.github_id, s.user_id, p.repo_full_name, p.repo_id,
            p.default_branch, p.last_revision, p.maintainer_id
     FROM submissions s JOIN users u ON u.id = s.user_id JOIN projects p ON p.id = s.project_id
     WHERE s.status IN ('reported','verified') AND s.pr_number IS NOT NULL AND p.status = 'approved'
       AND (?1 IS NULL OR s.project_id = ?1)
     ORDER BY s.updated_at LIMIT 25`,
  )
    .bind(projectId ?? null)
    .all<Candidate>();

  const pulls = new Map<string, Pull | null>();
  const contained = new Map<string, boolean>();
  let accepted = 0;

  for (const c of results) {
    const key = `${c.repo_full_name}#${c.pr_number}`;
    if (!pulls.has(key)) {
      if (pulls.size >= maxPulls) continue;
      try {
        pulls.set(key, await gh<Pull>(env, `/repos/${c.repo_full_name}/pulls/${c.pr_number}`));
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        pulls.set(key, null);
      }
    }
    const pr = pulls.get(key);
    // Touch the row so the queue rotates instead of rechecking the same PRs forever.
    await env.DB.prepare("UPDATE submissions SET updated_at = ? WHERE id = ?").bind(now(), c.id).run();
    if (!pr) continue;

    if (pr.state === "closed" && !pr.merged) {
      await rejectSubmission(env.DB, c.id);
      continue;
    }
    if (c.status !== "verified" || !pr.merged || !pr.merge_commit_sha || !c.last_revision) continue;
    if (pr.base.repo.id !== c.repo_id || pr.base.ref !== c.default_branch) continue;
    if (pr.user?.id !== c.github_id || !pr.body?.includes(claimMarker(c.claim_id))) continue;

    const range = `${pr.merge_commit_sha}...${c.last_revision}`;
    if (!contained.has(range)) {
      try {
        const cmp = await gh<{ status: string }>(env, `/repos/${c.repo_full_name}/compare/${range}`);
        contained.set(range, cmp.status === "ahead" || cmp.status === "identical");
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        contained.set(range, false);
      }
    }
    if (!contained.get(range)) continue;
    await accept(env.DB, c.id, "pr", c.user_id === c.maintainer_id);
    accepted++;
  }
  return { checked: pulls.size, accepted };
}

export async function accept(db: D1Database, id: number, via: "pr" | "maintainer", self: boolean) {
  const t = now();
  // A maintainer attesting a still-reported match also verifies it and closes the task.
  await db.batch([
    db
      .prepare(
        `UPDATE submissions SET status = 'accepted', accepted_via = ?2, self_accepted = ?3, accepted_at = ?4, updated_at = ?4,
           verification = CASE WHEN verification = 'none' THEN 'maintainer' ELSE verification END
         WHERE id = ?1 AND status IN ('reported','verified')`,
      )
      .bind(id, via, self ? 1 : 0, t),
    db
      .prepare(
        `UPDATE tasks SET state = 'matched', claim_id = NULL WHERE (project_id, fid, fingerprint) IN
           (SELECT project_id, fid, fingerprint FROM submissions WHERE id = ? AND status = 'accepted')`,
      )
      .bind(id),
  ]);
}
