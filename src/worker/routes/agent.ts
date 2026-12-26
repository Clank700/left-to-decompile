import { Hono } from "hono";
import { claimRefSchema, claimSchema, linkPrSchema, submitSchema } from "../../shared/protocol";
import { claimTasks, heartbeat, release } from "../allocate";
import { requireAgent } from "../auth";
import { linkPr, submitResults } from "../submit";
import { ApiError, body, now, type Ctx } from "../util";
import { claimMarker, reconcile } from "../verify";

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
    const { results: projects } = await db
      .prepare(
        `SELECT id, slug, repo_full_name, default_branch, target, instructions_revision FROM projects
         WHERE status = 'approved' AND paused = 0 AND (?1 IS NULL OR slug = ?1) AND (?2 IS NULL OR id = ?2)
         ORDER BY random() LIMIT 3`,
      )
      .bind(req.project ?? null, scope)
      .all<Target>();
    if (!projects.length) throw new ApiError(404, "no_project", "No matching project is accepting work.");

    for (const p of projects) {
      const claim = await claimTasks(db, {
        projectId: p.id,
        userId: c.get("user").id,
        count: req.count,
        minTier: req.min_tier,
        maxTier: req.max_tier,
        model: req.model,
        effort: req.effort,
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
        });
    }
    return c.json({ claim_id: null, tasks: [], message: "No tasks available within your tier range and limits." });
  })
  .post("/heartbeat", async (c) => {
    const { claim_ids } = await body(c, claimRefSchema);
    const live = await heartbeat(c.env.DB, c.get("user").id, claim_ids);
    return c.json({ live, lapsed: claim_ids.filter((id) => !live.some((l) => l.id === id)) });
  })
  .post("/release", async (c) => {
    const { claim_ids } = await body(c, claimRefSchema);
    return c.json({ released: await release(c.env.DB, c.get("user").id, claim_ids) });
  })
  .post("/submit", async (c) => {
    const req = await body(c, submitSchema);
    return c.json({ results: await submitResults(c.env.DB, c.get("user").id, req) });
  })
  .post("/pr", async (c) => {
    const req = await body(c, linkPrSchema);
    const { project_id, linked } = await linkPr(c.env.DB, c.get("user").id, req.claim_id, req.pr_number);
    if (linked) await reconcile(c.env, project_id, 2);
    return c.json({ linked });
  })
  .get("/status", async (c) => {
    const db = c.env.DB;
    const user = c.get("user").id;
    const [claims, submissions] = await db.batch([
      db.prepare(
        `SELECT x.id AS claim_id, p.slug AS project, x.expires_at, t.fid AS id, t.unit, t.size, t.tier
         FROM claims x JOIN tasks t ON t.claim_id = x.id JOIN projects p ON p.id = x.project_id
         WHERE x.user_id = ? AND x.expires_at > ?`,
      ).bind(user, now()),
      db.prepare(
        `SELECT s.claim_id, p.slug AS project, s.fid AS id, s.status, s.verification, s.pr_number
         FROM submissions s JOIN projects p ON p.id = s.project_id
         WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 100`,
      ).bind(user),
    ]);
    return c.json({ active: claims!.results, submissions: submissions!.results });
  });
