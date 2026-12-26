import { gh, type Pull } from "./github";
import { LIMITS } from "../shared/protocol";
import { rejectSubmissions } from "./submit";
import { ApiError, now, type Env } from "./util";

/** Automatic acceptance requires the PR body to name the claim it completes. */
export const claimMarker = (claimId: string) => `LTD-Claim: ${claimId}`;

interface Candidate {
  id: number;
  claim_id: string;
  pr_number: number;
  status: "reported" | "verified";
  base_revision: string | null;
  match_revision: string | null;
  github_id: number;
  user_id: number;
  repo_full_name: string;
  repo_id: number;
  default_branch: string;
  maintainer_id: number;
}

/** GitHub allows 50 outgoing requests per invocation; pull requests take the rest. */
const MOST_COMPARES = 30;

/** Reject a PR link that could never earn credit. */
export async function checkPull(env: Env, claim: { id: string; project_id: number }, githubId: number, number: number) {
  const p = await env.DB.prepare("SELECT repo_full_name, repo_id, default_branch FROM projects WHERE id = ?")
    .bind(claim.project_id)
    .first<{ repo_full_name: string; repo_id: number; default_branch: string }>();
  const pr = await gh<Pull>(env, `/repos/${p!.repo_full_name}/pulls/${number}`);
  const wrong =
    pr.base.repo.id !== p!.repo_id || pr.base.ref !== p!.default_branch
      ? "it does not target the project's default branch"
      : pr.user?.id !== githubId
        ? "it was not opened by your GitHub account"
        : !pr.body?.includes(claimMarker(claim.id))
          ? `its body lacks the line "${claimMarker(claim.id)}"`
          : null;
  if (wrong) throw new ApiError(400, "unusable_pr", `That pull request cannot be linked: ${wrong}.`);
}

/**
 * Turn verified submissions into accepted credit using upstream evidence:
 *   1. authenticated reports show the function flip from unmatched (base_revision)
 *      to matched (match_revision) on the default branch, and
 *   2. the linked PR, opened by this contributor and naming the claim, merged
 *      inside that window.
 * Anything else is left for the maintainer to attest.
 *
 * A pull request of a thousand functions is credited in one call: GitHub is asked
 * once per pull request and revision pair, and the writes are set-based, so both
 * stay inside the free plan's per-request limits whatever the number of rows.
 */
export async function reconcile(env: Env, projectId?: number, maxPulls = 8) {
  const select = `SELECT s.id, s.claim_id, s.pr_number, s.status, s.base_revision, s.match_revision, u.github_id, s.user_id,
      p.repo_full_name, p.repo_id, p.default_branch, p.maintainer_id
    FROM submissions s JOIN users u ON u.id = s.user_id JOIN projects p ON p.id = s.project_id
    WHERE s.status IN ('reported','verified') AND s.pr_number IS NOT NULL AND p.status = 'approved'`;
  // Failed checks move to the back of the queue, so each row is retried in turn.
  const query = projectId === undefined
    ? env.DB.prepare(`${select} ORDER BY s.updated_at LIMIT 2000`)
    : env.DB.prepare(`${select} AND s.project_id = ? ORDER BY s.updated_at LIMIT 2000`).bind(projectId);
  const { results } = await query.all<Candidate>();

  const pulls = new Map<string, Pull | null>();
  const compares = new Map<string, { status: string; ahead_by?: number }>();
  const accepted: number[] = [], closed: number[] = [], waiting: number[] = [];

  const lookup = async <T>(path: string) => {
    try {
      return await gh<T>(env, path);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return null;
    }
  };
  /** How `head` relates to `base`: ahead, behind, identical or diverged. */
  const compare = async (repo: string, base: string, head: string) => {
    const path = `/repos/${repo}/compare/${base}...${head}`;
    // Unasked is "unknown", which credits nothing; the next run picks it up.
    if (!compares.has(path) && compares.size >= MOST_COMPARES) return { status: "unknown", ahead_by: undefined };
    if (!compares.has(path)) compares.set(path, (await lookup<{ status: string; ahead_by?: number }>(path)) ?? { status: "unknown" });
    return compares.get(path)!;
  };

  for (const c of results) {
    const key = `${c.repo_full_name}#${c.pr_number}`;
    if (!pulls.has(key)) {
      if (pulls.size >= maxPulls) continue;
      pulls.set(key, await lookup<Pull>(`/repos/${c.repo_full_name}/pulls/${c.pr_number}`));
    }
    const pr = pulls.get(key);
    const idle = pr && !pr.merged && pr.updated_at !== undefined && Date.parse(pr.updated_at) < (now() - LIMITS.linkedIdleSeconds) * 1000;
    if ((pr?.state === "closed" && !pr.merged) || idle) {
      closed.push(c.id);
      continue;
    }
    waiting.push(c.id);
    if (!pr) continue;
    if (c.status !== "verified" || !pr.merged || !pr.merge_commit_sha || !c.base_revision || !c.match_revision) continue;
    if (pr.base.repo.id !== c.repo_id || pr.base.ref !== c.default_branch) continue;
    if (pr.user?.id !== c.github_id || !pr.body?.includes(claimMarker(c.claim_id))) continue;

    const inMatch = (await compare(c.repo_full_name, pr.merge_commit_sha, c.match_revision)).status;
    if (inMatch !== "ahead" && inMatch !== "identical") continue;
    // The merge must be newer than the last revision that still showed it unmatched.
    if ((await compare(c.repo_full_name, c.base_revision, pr.merge_commit_sha)).status !== "ahead") continue;
    // Anyone else's merge in the same window could be what matched the function. The window
    // must be exactly this pull request: squashed (1 commit), rebased or merged.
    const window = (await compare(c.repo_full_name, c.base_revision, c.match_revision)).ahead_by;
    if (!pr.commits || ![1, pr.commits, pr.commits + 1].includes(window ?? 0)) continue;
    waiting.pop();
    accepted.push(c.id);
  }
  if (accepted.length) await accept(env.DB, accepted, "pr");
  if (closed.length) await rejectSubmissions(env.DB, closed);
  // Rows that were looked at go to the back of the queue, so each is retried in turn.
  if (waiting.length)
    await env.DB.prepare("UPDATE submissions SET updated_at = ? WHERE id IN (SELECT value FROM json_each(?))")
      .bind(now(), JSON.stringify(waiting)).run();
  return { checked: pulls.size, accepted: accepted.length };
}

export async function accept(db: D1Database, ids: number[], via: "pr" | "maintainer") {
  const t = now(), list = JSON.stringify(ids);
  // A maintainer attesting a still-reported match also verifies it and closes the task.
  await db.batch([
    db
      .prepare(
        `UPDATE submissions SET status = 'accepted', accepted_via = ?2, accepted_at = ?3, updated_at = ?3,
           -- Credit a maintainer gives their own work is kept out of rankings.
           self_accepted = (user_id = (SELECT p.maintainer_id FROM projects p WHERE p.id = submissions.project_id)),
           verification = CASE WHEN verification = 'none' THEN 'maintainer' ELSE verification END,
           -- A breakthrough: at least two other contributors had given up on this exact version.
           breakthrough = (SELECT COUNT(DISTINCT a.user_id) >= 2 FROM attempts a JOIN users u ON u.id = a.user_id AND u.github_id > 0
             WHERE a.project_id = submissions.project_id AND a.fid = submissions.fid AND a.user_id != submissions.user_id
               AND a.fingerprint = submissions.fingerprint AND a.outcome = 'failed' AND a.reason IN ('nonmatching','too_hard'))
         WHERE id IN (SELECT value FROM json_each(?1)) AND status IN ('reported','verified')`,
      )
      .bind(list, via, t),
    db
      .prepare(
        `UPDATE tasks SET state = 'matched', claim_id = NULL WHERE (project_id, fid, fingerprint) IN
           (SELECT project_id, fid, fingerprint FROM submissions
            WHERE id IN (SELECT value FROM json_each(?)) AND status = 'accepted')`,
      )
      .bind(list),
  ]);
}
