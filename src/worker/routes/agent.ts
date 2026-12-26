import { Hono } from "hono";
import { claimRefSchema, claimSchema, LIMITS, linkPrSchema, submitSchema } from "../../shared/protocol";
import { claimTasks, heartbeat, release } from "../allocate";
import { live, settle } from "../marathon";
import { requireAgent } from "../auth";
import { linkPr, ownClaim, submitResults } from "../submit";
import { ApiError, body, now, type Ctx } from "../util";
import { checkPull, claimMarker, reconcile } from "../verify";

interface Target {
  id: number;
  slug: string;
  repo_full_name: string;
  default_branch: string;
  target: string;
  instructions_revision: string | null;
}

export const agentRoutes = new Hono<Ctx>()
  .use(requireAgent)
  .post("/claim", async (c) => {
    const req = await body(c, claimSchema);
    if (req.min_tier > req.max_tier) throw new ApiError(400, "invalid", "min_tier exceeds max_tier");
    const db = c.env.DB;
    if ((await db.prepare("SELECT value FROM settings WHERE key = 'intake'").first<string>("value")) !== "open")
      throw new ApiError(503, "intake_closed", "New work is not being assigned right now.");

    const scope = c.get("tokenProject");
    // A running marathon takes every claim, whatever was selected.
    await settle(db);
    const marathon = req.skip_marathon ? null : await live(db);
    if (marathon && scope !== null && scope !== marathon.project_id)
      throw new ApiError(409, "marathon_running",
        `A marathon for ${marathon.slug} is running and this token is limited to another project. Create an unrestricted token.`);

    const wanted = req.projects ?? (req.project ? [req.project] : null);
    const { results: projects } = await db
      .prepare(
        `SELECT p.id, p.slug, p.repo_full_name, p.default_branch, p.target, p.instructions_revision FROM projects p
         WHERE p.status = 'approved' AND p.paused = 0 AND (?2 IS NULL OR p.id = ?2)
           AND (CASE WHEN ?5 IS NOT NULL THEN p.id = ?5 ELSE
                  (?1 IS NULL OR p.slug IN (SELECT value FROM json_each(?1)))
                  AND (?3 = 0 OR EXISTS (SELECT 1 FROM follows f WHERE f.user_id = ?4 AND
                        ((f.kind = 'project' AND f.value = p.slug) OR (f.kind = 'console' AND f.value = p.platform)
                         OR (f.kind = 'franchise' AND f.value = p.franchise))))
                END)
         ORDER BY random() LIMIT 3`,
      )
      .bind(wanted && JSON.stringify(wanted), scope, req.followed ? 1 : 0, c.get("user").id, marathon?.project_id ?? null)
      .all<Target>();
    if (!projects.length) throw new ApiError(404, "no_project", "No matching project is accepting work.");

    for (const p of projects) {
      const claim = await claimTasks(db, {
        projectId: p.id,
        userId: c.get("user").id,
        count: req.count,
        // An explicit list of tiers replaces the range.
        minTier: req.tiers ? 1 : req.min_tier,
        maxTier: req.tiers ? 6 : req.max_tier,
        model: req.model,
        effort: req.effort,
        agent: req.agent,
        tiers: req.tiers,
        marathonId: marathon?.id,
      });
      if (claim)
        return c.json({
          ...claim,
          project: {
            slug: p.slug,
            repository: `https://github.com/${p.repo_full_name}`,
            default_branch: p.default_branch,
            target: p.target,
            instructions: ".ltd/AGENT.md",
            instructions_revision: p.instructions_revision,
          },
          pr_marker: claimMarker(claim.claim_id),
          marathon: marathon ? { id: marathon.id, ends_at: marathon.ends_at } : null,
        });
    }
    return c.json({ claim_id: null, tasks: [], message: "No tasks available within your tier range and limits." });
  })
  .post("/heartbeat", async (c) => {
    const { claim_ids } = await body(c, claimRefSchema);
    const live = await heartbeat(c.env.DB, c.get("user").id, claim_ids, c.get("tokenProject"));
    return c.json({ live, lapsed: claim_ids.filter((id) => !live.some((l) => l.id === id)) });
  })
  .post("/release", async (c) => {
    const { claim_ids } = await body(c, claimRefSchema);
    return c.json({ released: await release(c.env.DB, c.get("user").id, claim_ids, c.get("tokenProject")) });
  })
  .post("/submit", async (c) => {
    const req = await body(c, submitSchema);
    return c.json({ results: await submitResults(c.env.DB, c.get("user").id, req, c.get("tokenProject")) });
  })
  .post("/pr", async (c) => {
    const req = await body(c, linkPrSchema);
    const user = c.get("user");
    const claim = await ownClaim(c.env.DB, user.id, req.claim_id, c.get("tokenProject"));
    // Validate before linking: a linked PR buys a longer review window.
    await checkPull(c.env, claim, user.github_id, req.pr_number);
    const linked = await linkPr(c.env.DB, claim, req.pr_number);
    if (linked) await reconcile(c.env, claim.project_id, 2);
    return c.json({ linked });
  })
  .get("/status", async (c) => {
    const db = c.env.DB;
    const user = c.get("user").id;
    const scope = c.get("tokenProject");
    const [claims, submissions] = await db.batch([
      db.prepare(
        `SELECT x.id AS claim_id, p.slug AS project, p.target, x.expires_at, t.fid AS id, t.unit, t.size, t.tier
         FROM claims x JOIN tasks t ON t.claim_id = x.id JOIN projects p ON p.id = x.project_id
         WHERE x.user_id = ?1 AND x.created_at > ?3 AND x.expires_at > ?2 AND (?4 IS NULL OR x.project_id = ?4)`,
      ).bind(user, now(), now() - LIMITS.leaseMaxSeconds, scope),
      db.prepare(
        `SELECT s.claim_id, p.slug AS project, s.fid AS id, s.status, s.verification, s.pr_number
         FROM submissions s JOIN projects p ON p.id = s.project_id
         WHERE s.user_id = ?1 AND (?2 IS NULL OR s.project_id = ?2) ORDER BY s.id DESC LIMIT 100`,
      ).bind(user, scope),
    ]);
    return c.json({ active: claims!.results, submissions: submissions!.results });
  });
