import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyActionsToken } from "../src/worker/github";
import { clearMemo } from "../src/worker/routes/public";
import { expireSubmissions } from "../src/worker/submit";
import { applyReport } from "../src/worker/sync";
import { b64url } from "../src/worker/util";
import { accept, claimMarker, reconcile } from "../src/worker/verify";
import { call, env, fn, hex, project, report, reset, REV, user, type TestUser } from "./helpers";

let maintainer: TestUser, alice: TestUser, bob: TestUser;
let p: Awaited<ReturnType<typeof project>>;

beforeEach(async () => {
  await reset();
  clearMemo();
  maintainer = await user(1, "maint");
  alice = await user(2, "alice");
  bob = await user(3, "bob");
  p = await project(maintainer);
});
afterEach(() => vi.unstubAllGlobals());

const sync = (functions: ReturnType<typeof fn>[], over: Record<string, unknown> = {}) =>
  call(`/api/sync/${p.slug}/report`, { token: p.sync, body: report(functions, over) });
const claim = (u: TestUser, body: object = {}) => call("/api/agent/claim", { token: u.agent, body });
const submit = (u: TestUser, claimId: string, ids: string[], outcome = "matched") =>
  call("/api/agent/submit", { token: u.agent, body: { claim_id: claimId, results: ids.map((id) => ({ id, outcome })) } });
const state = (id: string) => env.DB.prepare("SELECT state FROM tasks WHERE fid = ?").bind(id).first<string>("state");
const credit = () => env.DB.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'accepted'").first<number>("n");
const many = (n: number) => Array.from({ length: n }, (_, i) => fn(i + 1));

describe("allocation", () => {
  it("never hands the same task to concurrent claimants", async () => {
    await sync(many(12));
    const users = [alice, bob, maintainer];
    const results = await Promise.all(Array.from({ length: 9 }, (_, i) => claim(users[i % 3]!, { count: 2 })));
    const ids = results.flatMap((r) => r.data.tasks.map((t: { id: string }) => t.id));
    expect(ids.length).toBe(12);
    expect(new Set(ids).size).toBe(12);
  });

  it("enforces per-user and per-project active limits", async () => {
    await sync(many(40));
    for (let i = 0; i < 3; i++) await claim(alice, { count: 10 });
    const held = await call("/api/agent/status", { token: alice.agent });
    expect(held.data.active.length).toBe(20);
    await env.DB.prepare("UPDATE projects SET max_active_tasks = 22").run();
    expect((await claim(bob, { count: 10 })).data.tasks.length).toBe(2);
  });

  it("recovers expired leases and refuses to revive them", async () => {
    await sync(many(1));
    const first = await claim(alice);
    expect((await claim(bob)).data.claim_id).toBeNull();
    await env.DB.prepare("UPDATE claims SET expires_at = 1").run();
    expect((await claim(bob)).data.tasks.length).toBe(1);
    const beat = await call("/api/agent/heartbeat", { token: alice.agent, body: { claim_ids: [first.data.claim_id] } });
    expect(beat.data.lapsed).toEqual([first.data.claim_id]);
    expect((await submit(alice, first.data.claim_id, [hex(1, 32)])).data.results[0].status).toBe("not_held");
  });

  it("locks whole units when asked", async () => {
    await env.DB.prepare("UPDATE projects SET lock_unit = 1").run();
    await sync([fn(1, { unit: hex(1, 16) }), fn(2, { unit: hex(1, 16) })]);
    expect((await claim(alice, { count: 1 })).data.tasks.length).toBe(1);
    expect((await claim(bob)).data.claim_id).toBeNull();
  });

  it("stops when paused, unapproved or intake is closed", async () => {
    await sync(many(2));
    await env.DB.prepare("UPDATE projects SET paused = 1").run();
    expect((await claim(alice)).status).toBe(404);
    await env.DB.prepare("UPDATE projects SET paused = 0, status = 'pending'").run();
    expect((await claim(alice)).status).toBe(404);
    await call("/api/admin/intake", { cookie: maintainer.cookie, body: { intake: "closed" } });
    expect((await claim(alice)).status).toBe(503);
  });

  it("does not re-offer a failed function to the same contributor, and raises its tier", async () => {
    await sync(many(1));
    for (const u of [alice, bob]) {
      const c = await claim(u);
      await call("/api/agent/submit", { token: u.agent, body: { claim_id: c.data.claim_id, results: [{ id: hex(1, 32), outcome: "failed", reason: "too_hard" }] } });
    }
    expect((await claim(alice, { max_tier: 6 })).data.claim_id).toBeNull();
    expect(await env.DB.prepare("SELECT tier FROM tasks").first("tier")).toBe(2);
  });
});

describe("synchronisation", () => {
  it("invalidates only what changed", async () => {
    await sync(many(3));
    const c = await claim(alice, { count: 3 });
    await sync([fn(1, { fingerprint: hex(77, 16) })], { revision: "b".repeat(40), committed_at: 2000, remove: [hex(2, 32)] });
    const held = (await call("/api/agent/status", { token: alice.agent })).data.active.map((t: any) => t.id);
    expect(held).toEqual([hex(3, 32)]);
    expect(await state(hex(2, 32))).toBe("removed");
    expect((await submit(alice, c.data.claim_id, [hex(1, 32)])).data.results[0].status).toBe("not_held");
  });

  it("rejects stale, mistargeted, oversized and unauthenticated reports", async () => {
    await sync(many(1), { committed_at: 5000 });
    expect((await sync(many(1), { committed_at: 4000 })).status).toBe(409);
    expect((await sync(many(1), { target: "v2", committed_at: 6000 })).status).toBe(400);
    expect((await sync([{ ...fn(1), source: "int main(){}" } as never], { committed_at: 6000 })).status).toBe(400);
    expect((await call(`/api/sync/${p.slug}/report`, { token: "ltd_sync_" + "x".repeat(40), body: report(many(1)) })).status).toBe(401);
    expect((await call(`/api/sync/${p.slug}/report`, { token: alice.agent, body: report(many(1)) })).status).toBe(401);
  });

  it("enforces the daily quota", async () => {
    await env.DB.prepare("UPDATE projects SET quota_day = ?, quota_used = 40000").bind(new Date().toISOString().slice(0, 10)).run();
    expect((await sync(many(1))).status).toBe(429);
  });
});

/** `parent` is what the branch was before the merge; the first synced revision is all a's. */
function github(pr: Record<string, unknown>, parent = "a".repeat(40)) {
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(url.includes("/git/commits/") ? { parents: [{ sha: parent }] } : pr));
}
const pull = (claimId: string, over: Record<string, unknown> = {}) => ({
  merged: true, commits: 1, state: "closed", body: claimMarker(claimId), merge_commit_sha: "d".repeat(40),
  user: { id: alice.githubId }, base: { ref: "main", repo: { id: 99 } }, ...over,
});

describe("verification and attribution", () => {
  async function submitted() {
    await sync(many(1));
    const c = await claim(alice);
    await submit(alice, c.data.claim_id, [hex(1, 32)]);
    return c.data.claim_id as string;
  }
  const merged = () => sync([fn(1, { matched: true })], { revision: "d".repeat(40), committed_at: 2000 });
  const link = (claimId: string) => call("/api/agent/pr", { token: alice.agent, body: { claim_id: claimId, pr_number: 7 } });

  it("gives no credit for a claim of success alone", async () => {
    await submitted();
    await reconcile(env);
    expect(await credit()).toBe(0);
    expect(await state(hex(1, 32))).toBe("submitted");
    expect((await claim(bob)).data.claim_id).toBeNull();
  });

  it("credits a whole large pull request at once", async () => {
    await sync(many(200));
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const c = await claim(alice, { count: 10 });
      await submit(alice, c.data.claim_id, c.data.tasks.map((t: any) => t.id));
      ids.push(c.data.claim_id);
    }
    github(pull("", { body: ids.map(claimMarker).join("\n") }));
    for (const id of ids) await link(id);
    await sync(many(200).map((f) => ({ ...f, matched: true })), { revision: "d".repeat(40), committed_at: 2000 });
    expect(await credit()).toBe(50);
  });

  it("counts reserved functions against the share one account may have waiting", async () => {
    await sync(many(60));
    // 40 already wait behind a pull request, so 10 more may be reserved, not 20.
    await env.DB.prepare(`INSERT INTO submissions (project_id, fid, fingerprint, user_id, claim_id, size, tier, tier_version, status, pr_number, created_at, updated_at)
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 40)
      SELECT p.id, printf('%032x', 9000 + i), 'x', u.id, 'old', 16, 1, 1, 'reported', 1, unixepoch(), unixepoch()
      FROM n, projects p, users u WHERE u.login = 'alice'`).run();
    expect((await claim(alice, { count: 10 })).data.tasks).toHaveLength(10);
    expect((await claim(alice, { count: 10 })).data.claim_id).toBeNull();
  });

  it("stops one account holding a project with pull requests nobody merges", async () => {
    await sync(many(100));
    github(pull("", { merged: false, state: "open" }));
    for (let i = 0; i < 5; i++) {
      const c = await claim(alice, { count: 10 });
      await submit(alice, c.data.claim_id, c.data.tasks.map((t: any) => t.id));
      github(pull(c.data.claim_id, { merged: false, state: "open" }));
      await link(c.data.claim_id);
    }
    expect((await claim(alice, { count: 10 })).data.claim_id).toBeNull();
    expect((await claim(bob)).data.claim_id).not.toBeNull();
    // An abandoned pull request lets go.
    github(pull("", { merged: false, state: "open", updated_at: "2000-01-01T00:00:00Z" }));
    await reconcile(env);
    expect(await state(hex(1, 32))).toBe("open");
  });

  it("credits once when the report and merged PR agree", async () => {
    const id = await submitted();
    github(pull(id));
    await link(id);
    expect(await credit()).toBe(0);
    await merged();
    await merged();
    await reconcile(env);
    expect(await credit()).toBe(1);
    const board = await call("/api/leaderboard");
    expect(board.data.leaderboard).toMatchObject([{ login: "alice", functions: 1, bytes: 17 }]);
    expect((await submit(alice, id, [hex(1, 32)])).data.results[0].status).toBe("already_recorded");
  });

  it.each([
    ["another author", { user: { id: 12345 } }],
    ["no claim marker", { body: "fixes stuff" }],
    ["another repository", { base: { ref: "main", repo: { id: 1 } } }],
    ["another branch", { base: { ref: "dev", repo: { id: 99 } } }],
    ["unmerged", { merged: false, state: "open" }],
    ["a merge that is not the reported revision", { merge_commit_sha: "e".repeat(40) }],
  ])("gives no credit for %s", async (_name, over) => {
    const id = await submitted();
    github(pull(id, over));
    await link(id);
    await merged();
    expect(await credit()).toBe(0);
  });

  it("refuses a difference taken from a copy that has since changed", async () => {
    await sync(many(1), { revision: "a".repeat(40), committed_at: 1000 });
    await sync([fn(2)], { revision: "b".repeat(40), committed_at: 1500 });
    const late = await sync([], { revision: "c".repeat(40), committed_at: 2000, based_on: "a".repeat(40) });
    expect(late.status).toBe(409);
    expect(late.data.error).toBe("stale_index");
  });

  it("gives no credit when another merge landed since the last unmatched report", async () => {
    const id = await submitted();
    github(pull(id), "b".repeat(40));
    await link(id);
    await merged();
    expect(await credit()).toBe(0);
  });

  it("credits a merge commit of a pull request with several commits", async () => {
    const id = await submitted();
    github(pull(id, { commits: 3 }));
    await link(id);
    await merged();
    expect(await credit()).toBe(1);
  });

  it("reopens the task when the PR is closed unmerged", async () => {
    const id = await submitted();
    github(pull(id, { merged: false }));
    await link(id);
    expect(await state(hex(1, 32))).toBe("open");
    expect(await credit()).toBe(0);
  });

  it("expires unlinked reports", async () => {
    await submitted();
    await env.DB.prepare("UPDATE submissions SET created_at = 1").run();
    await expireSubmissions(env.DB);
    expect(await state(hex(1, 32))).toBe("open");
  });

  it("groups the queue by pull request and decides on one at once", async () => {
    await sync(many(3));
    const c = await claim(alice, { count: 3 }), path = `/api/maintain/projects/${p.slug}/submissions`;
    await submit(alice, c.data.claim_id, [1, 2, 3].map((n) => hex(n, 32)));
    await env.DB.prepare("UPDATE submissions SET pr_number = 7 WHERE fid != ?").bind(hex(3, 32)).run();
    const queue = (await call(path, { cookie: maintainer.cookie })).data;
    expect(queue).toMatchObject({ pulls: [{ pr_number: 7, functions: 2, built: 0, login: "alice" }], submissions: [{ size: 19 }] });
    // Nothing is in the project's build yet, so there is nothing to credit by hand.
    expect((await call(path, { cookie: maintainer.cookie, body: { decision: "accept", pr_number: 7 } })).status).toBe(404);
    expect((await call(path, { cookie: bob.cookie, body: { decision: "reject", pr_number: 7 } })).status).toBe(404);
    expect((await call(path, { cookie: maintainer.cookie, body: { decision: "reject" } })).status).toBe(400);
    expect((await call(path, { cookie: maintainer.cookie, body: { decision: "reject", pr_number: 7 } })).data.changed).toBe(2);
    expect(await state(hex(1, 32))).toBe("open");
    expect(await state(hex(3, 32))).toBe("submitted");
  });

  it("marks maintainer self-acceptance and shows it on the leaderboard", async () => {
    await sync(many(1));
    const c = await claim(maintainer);
    await submit(maintainer, c.data.claim_id, [hex(1, 32)]);
    vi.stubGlobal("fetch", async () => Response.json({ id: 99, private: false, permissions: { admin: true } }));
    const list = await call(`/api/maintain/projects/${p.slug}/submissions`, { cookie: maintainer.cookie });
    await call(`/api/maintain/projects/${p.slug}/submissions/${list.data.submissions[0].id}`, { cookie: maintainer.cookie, body: { decision: "accept" } });
    expect(await credit()).toBe(1);
    expect(await state(hex(1, 32))).toBe("matched");
    expect((await call("/api/leaderboard")).data.leaderboard).toMatchObject([{ login: "maint", functions: 1 }]);
  });
});

describe("authorisation", () => {
  it("blocks cross-origin mutations, strangers and non-admins", async () => {
    const path = `/api/maintain/projects/${p.slug}/settings`;
    expect((await call(path, { cookie: maintainer.cookie, origin: "https://evil.test", body: { paused: true } })).status).toBe(403);
    expect((await call(path, { cookie: maintainer.cookie, origin: null, body: { paused: true } })).status).toBe(403);
    expect((await call(path, { cookie: alice.cookie, body: { paused: true } })).status).toBe(404);
    expect((await call("/api/admin/projects", { cookie: alice.cookie })).status).toBe(403);
    expect((await call("/api/me")).status).toBe(401);
    expect((await call("/api/agent/status", { cookie: alice.cookie })).status).toBe(401);
  });

  it("cuts off suspended users and revoked tokens", async () => {
    await sync(many(1));
    await claim(alice);
    await call("/api/admin/users/alice", { cookie: maintainer.cookie, body: { suspended: true } });
    expect((await claim(alice)).status).toBe(403);
    expect((await claim(bob)).data.tasks.length).toBe(1);
    await env.DB.prepare("UPDATE tokens SET revoked_at = 1 WHERE user_id = ?").bind(bob.id).run();
    expect((await claim(bob)).status).toBe(401);
  });

  it("registers a project only for a repository administrator", async () => {
    const body = { repo: "owner/new", slug: "new-one", name: "N", summary: "s", target: "v1", platform: "Game Boy Advance", arch: "y", compiler: "z", basis: "community", accept_terms: "2026-12-26" };
    const repo = (admin: boolean) => vi.stubGlobal("fetch", async () =>
      Response.json({ id: 5, full_name: "owner/new", private: false, default_branch: "main", pushed_at: new Date().toISOString(), permissions: { admin } }));
    repo(false);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie, body })).status).toBe(403);
    repo(true);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie, body: { ...body, accept_terms: "old" } })).status).toBe(400);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie, body: { ...body, platform: "GBA" } })).status).toBe(400);
    const { platforms } = (await call("/api/meta")).data as { platforms: Record<string, string[]> };
    const names = Object.values(platforms).flat();
    expect(names).toEqual(expect.arrayContaining(["Game Boy Advance", "Other"]));
    expect(new Set(names).size).toBe(names.length);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie, body: { ...body, basis: "borrowed" } })).status).toBe(400);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie, body })).status).toBe(201);
    expect((await call("/api/maintain/projects", { cookie: alice.cookie })).data.projects).toMatchObject([{ slug: body.slug, status: "draft" }]);
  });

  it("offers only public repositories the maintainer administers", async () => {
    const repo = (full_name: string, over: object = {}) => ({ full_name, private: false, fork: false, description: null, permissions: { admin: true }, ...over });
    vi.stubGlobal("fetch", async () => Response.json([repo("a/yes", { topics: ["n64"] }), repo("a/pushonly", { permissions: { admin: false } }), repo("a/secret", { private: true }), repo("a/old", { archived: true })]));
    expect((await call("/api/maintain/repos", { cookie: alice.cookie })).data).toEqual({ repos: [{ name: "a/yes", description: null, topics: ["n64"], fork: false }] });
    expect((await call("/api/maintain/repos")).status).toBe(401);
  });
});

describe("joining and leaving", () => {
  const setup = () => call(`/api/maintain/projects/${p.slug}/setup`, { cookie: maintainer.cookie });
  const listed = async () => { clearMemo(); return (await call("/api/projects")).data.projects.length; };

  it("follows the setup from pull request to first run", async () => {
    let answers: Record<string, unknown> = { pulls: [] };
    vi.stubGlobal("fetch", async (url: string) => {
      const hit = Object.keys(answers).find((k) => String(url).includes(k));
      return hit ? Response.json(answers[hit]) : new Response("", { status: 404 });
    });
    expect((await setup()).data).toMatchObject({ merged: false, pull: null, synced: false });
    answers = { pulls: [{ number: 4 }] };
    expect((await setup()).data).toMatchObject({ merged: false, pull: 4 });
    const manifest = (slug: string) => ({ content: btoa(`[project]\nslug = "${slug}"\ntarget = "v1"\n`).replace(/(.{20})/g, "$1\n") });
    answers = { "manifest.toml": manifest("wrong") };
    expect((await setup()).data).toMatchObject({ merged: true, problem: "slug", run: null });
    answers = { "manifest.toml": manifest(p.slug), "ltd.yml/runs": { workflow_runs: [{ id: 9, status: "completed", conclusion: "failure" }] } };
    expect((await setup()).data).toMatchObject({ merged: true, problem: null, run: { id: 9, conclusion: "failure" } });
    await sync(many(1));
    expect((await setup()).data).toMatchObject({ synced: true, merged: true });
    expect((await call(`/api/maintain/projects/${p.slug}/setup`, { cookie: alice.cookie })).status).toBe(404);
  });

  it("lets a maintainer remove a project at once and bring it back for review", async () => {
    await sync(many(3));
    const c = await claim(alice, { count: 1 });
    const path = `/api/maintain/projects/${p.slug}`;
    expect(await listed()).toBe(1);
    expect((await call(`${path}/remove`, { cookie: bob.cookie, body: {} })).status).toBe(404);
    expect((await call(`${path}/remove`, { cookie: maintainer.cookie, body: {} })).status).toBe(200);
    // No waiting for the memo in this isolate.
    expect((await call("/api/projects")).data.projects.length).toBe(0);
    expect((await call(`/api/projects/${p.slug}`)).status).toBe(404);
    expect((await claim(bob)).data.tasks?.length ?? 0).toBe(0);
    expect((await submit(alice, c.data.claim_id, [c.data.tasks[0].id])).data.results[0].status).toBe("not_held");
    expect((await sync(many(3))).status).toBeGreaterThanOrEqual(400);
    // An admin cannot put it back against the maintainer's wish.
    expect((await call(`/api/admin/projects/${p.slug}`, { cookie: maintainer.cookie, body: { decision: "approve", legal_basis: "community", revision: REV } })).status).toBe(409);
    // Nor can it get there by suspending the removed project first.
    expect((await call(`/api/admin/projects/${p.slug}`, { cookie: maintainer.cookie, body: { decision: "suspend" } })).status).toBe(200);
    expect((await call(`/api/admin/projects/${p.slug}`, { cookie: maintainer.cookie, body: { decision: "approve", legal_basis: "community", revision: REV } })).status).toBe(409);
    vi.stubGlobal("fetch", async () => Response.json({ id: 99, private: false, permissions: { admin: true } }));
    expect((await call(`${path}/restore`, { cookie: maintainer.cookie, body: {} })).status).toBe(200);
    expect(await listed()).toBe(0);
    expect((await call(`/api/admin/projects/${p.slug}`, { cookie: maintainer.cookie, body: { decision: "approve", legal_basis: "community", revision: REV } })).status).toBe(200);
    clearMemo();
    expect((await call("/api/projects")).data.projects[0].legal_basis).toBe("community");
  });

  it("delists in one step, and the maintainer cannot undo that", async () => {
    await sync(many(1));
    await claim(alice);
    expect((await call(`/api/admin/projects/${p.slug}`, { cookie: maintainer.cookie, body: { decision: "suspend" } })).status).toBe(200);
    expect(await listed()).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM claims WHERE expires_at > unixepoch()").first("n")).toBe(0);
    for (const step of ["remove", "restore"]) expect((await call(`/api/maintain/projects/${p.slug}/${step}`, { cookie: maintainer.cookie, body: {} })).status).toBe(409);
  });
});

describe("GitHub Actions identity", () => {
  it("accepts only a correctly signed token for this audience", async () => {
    const pair = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = { ...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey), kid: "k" };
    const enc = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)));
    const make = async (claims: object) => {
      const head = `${enc({ alg: "RS256", kid: "k" })}.${enc(claims)}`;
      const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(head));
      return `${head}.${b64url(new Uint8Array(sig))}`;
    };
    const good = { iss: "https://token.actions.githubusercontent.com", aud: "https://ltd.test", exp: Math.floor(Date.now() / 1000) + 60, repository_id: "99" };
    const keys = async () => [jwk];
    await expect(verifyActionsToken(await make(good), "https://ltd.test", keys)).resolves.toMatchObject({ repository_id: "99" });
    for (const bad of [{ aud: "https://other" }, { exp: 1 }, { iss: "https://evil" }])
      await expect(verifyActionsToken(await make({ ...good, ...bad }), "https://ltd.test", keys)).rejects.toThrow();
    const [h, , s] = (await make(good)).split(".");
    await expect(verifyActionsToken(`${h}.${enc({ ...good, repository_id: "1" })}.${s}`, "https://ltd.test", keys)).rejects.toThrow();
  });
});

describe("review regressions", () => {
  const link = (u: TestUser, claimId: string) => call("/api/agent/pr", { token: u.agent, body: { claim_id: claimId, pr_number: 7 } });
  async function reported(u = alice) {
    await sync(many(1));
    const c = await claim(u);
    await submit(u, c.data.claim_id, [hex(1, 32)]);
    return c.data.claim_id as string;
  }
  const matched = (rev: string, at: number) => sync([fn(1, { matched: true })], { revision: rev.repeat(40), committed_at: at });

  it("refuses to link a pull request that could never qualify", async () => {
    const id = await reported();
    github(pull(id, { user: { id: 12345 } }));
    expect((await link(alice, id)).status).toBe(400);
    expect(await env.DB.prepare("SELECT pr_number FROM submissions").first("pr_number")).toBeNull();
  });

  it("keeps a project-scoped token inside its project", async () => {
    await sync(many(2));
    const c = await claim(alice, { count: 1 });
    await env.DB.prepare("UPDATE tokens SET project_id = 12345 WHERE user_id = ? AND kind = 'agent'").bind(alice.id).run();
    expect((await submit(alice, c.data.claim_id, [c.data.tasks[0].id])).status).toBe(404);
    const beat = await call("/api/agent/heartbeat", { token: alice.agent, body: { claim_ids: [c.data.claim_id] } });
    expect(beat.data.live).toEqual([]);
    const released = await call("/api/agent/release", { token: alice.agent, body: { claim_ids: [c.data.claim_id] } });
    expect(released.data.released).toBe(0);
    expect((await call("/api/agent/status", { token: alice.agent })).data.active).toEqual([]);
  });

  it("ignores chunks of an older revision that arrive late", async () => {
    await sync(many(1), { committed_at: 1000 });
    const stale = { id: p.id, target: "v1", sync_committed_at: null, last_revision: null };
    await sync(many(1), { revision: "b".repeat(40), committed_at: 3000 });
    // A request that read the project before the newer report landed.
    await expect(applyReport(env.DB, stale, report([fn(1, { matched: true })], { committed_at: 2000, based_on: null }) as never, "maintainer")).rejects.toThrow();
    expect(await state(hex(1, 32))).toBe("open");
    expect(await env.DB.prepare("SELECT last_revision FROM projects").first("last_revision")).toBe("b".repeat(40));
  });

  it("lets a regressed function be repaired, by someone else", async () => {
    const id = await reported();
    github(pull(id));
    await link(alice, id);
    await matched("d", 2000);
    expect(await credit()).toBe(1);
    await sync(many(1), { revision: "e".repeat(40), committed_at: 3000 });
    expect((await claim(alice)).data.claim_id).toBeNull();
    const repair = await claim(bob);
    expect((await submit(bob, repair.data.claim_id, [hex(1, 32)])).data.results[0].status).toBe("recorded");
    expect(await credit()).toBe(1);
  });

  it("keeps tiers whole after a single failure", async () => {
    await sync(many(1));
    const c = await claim(alice);
    await call("/api/agent/submit", { token: alice.agent, body: { claim_id: c.data.claim_id, results: [{ id: hex(1, 32), outcome: "failed", reason: "too_hard" }] } });
    expect(await env.DB.prepare("SELECT tier, typeof(tier) AS t FROM tasks").first()).toEqual({ tier: 1, t: "integer" });
  });

  it("lapses verified reports nobody accepts", async () => {
    await reported();
    await matched("d", 2000);
    await env.DB.prepare("UPDATE submissions SET created_at = 1").run();
    await expireSubmissions(env.DB);
    expect(await env.DB.prepare("SELECT status FROM submissions").first("status")).toBe("expired");
    expect(await state(hex(1, 32))).toBe("matched");
  });

  it("counts empty claims against the daily limit, without leaving a live lease", async () => {
    expect((await claim(alice)).data.claim_id).toBeNull();
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n, SUM(expires_at > created_at) AS live FROM claims").first();
    expect(rows).toEqual({ n: 1, live: 0 });
  });

  it("rejects oversized bodies", async () => {
    const res = await call("/api/agent/claim", { token: alice.agent, body: { project: "x".repeat(200_000) } });
    expect(res.status).toBe(413);
  });
});

describe("public statistics", () => {
  it("separates upstream progress from LTD credit", async () => {
    await sync([fn(1, { matched: true }), fn(2)]);
    await project(maintainer, { slug: "done", repo_id: 100 }).then((d) =>
      call("/api/sync/done/report", { token: d.sync, body: report([fn(3, { matched: true })]) }));
    const { data } = await call("/api/stats");
    expect(data.upstream).toEqual({ projects: 2, completed: 1, functions: 3, matched_functions: 2, bytes: 54, matched_bytes: 36 });
    expect(data.ltd).toEqual({ contributors: 0, functions: 0, bytes: 0, prs: 0, breakthroughs: 0, daily: [] });
    const list = await call("/api/projects");
    expect(list.data.projects.map((p: any) => p.history.length)).toEqual([1, 1]);
  });
});

describe("push after every match", () => {
  it("links later matches to the same PR without repointing verified ones", async () => {
    await sync(many(2));
    const c = await claim(alice, { count: 2 });
    const id = c.data.claim_id as string;
    const link = (pr_number: number) => call("/api/agent/pr", { token: alice.agent, body: { claim_id: id, pr_number } });
    github(pull(id, { merged: false, state: "open" }));
    await submit(alice, id, [hex(1, 32)]);
    expect((await link(7)).data.linked).toBe(1);
    await sync([fn(1, { matched: true })], { revision: "d".repeat(40), committed_at: 2000 });
    await submit(alice, id, [hex(2, 32)]);
    expect((await link(8)).data.linked).toBe(1);
    const rows = await env.DB.prepare("SELECT pr_number FROM submissions ORDER BY fid").all();
    expect(rows.results).toEqual([{ pr_number: 7 }, { pr_number: 8 }]);
  });
});

describe("a contributor's own run", () => {
  const run = (who: TestUser, query = "since=0") => call(`/api/me/run?${query}`, { cookie: who.cookie });

  it("caps only reports without a pull request", async () => {
    await sync(many(3));
    await env.DB.prepare(`UPDATE projects SET stats_json = json_set(stats_json, '$.total', 1000)`).run();
    const row = env.DB.prepare(`INSERT INTO submissions (project_id, fid, fingerprint, user_id, claim_id, size, tier, tier_version, status, created_at, updated_at)
      VALUES (?, ?, 'x', ?, 'old', 16, 1, 1, 'reported', 1, 1)`);
    await env.DB.batch(Array.from({ length: 60 }, (_, i) => row.bind(p.id, hex(1000 + i, 32), alice.id)));
    expect((await claim(alice)).data.claim_id).toBeNull();
    await env.DB.prepare("UPDATE submissions SET pr_number = 7").run();
    expect((await claim(alice, { count: 3 })).data.tasks.length).toBe(3);
  });

  it("shows held work, then each report, and only to its owner", async () => {
    await sync(many(2));
    expect((await run(alice)).data).toMatchObject({ claims: [], held: [], submissions: [], started_at: null, cursor: 0 });
    const c = await claim(alice, { count: 2, agent: "codex" });
    const before = (await run(alice)).data;
    expect(before.held.map((h: any) => h.fid)).toEqual([hex(1, 32), hex(2, 32)]);
    expect(before.claims).toMatchObject([{ agent: "codex", lapsed: 0 }]);
    await submit(alice, c.data.claim_id, [hex(1, 32)]);
    const after = (await run(alice, `since=0&from=${before.cursor}`)).data;
    expect(after.held.length).toBe(1);
    expect(after.submissions).toMatchObject([{ fid: hex(1, 32), status: "reported", built: 0, pr_number: null }]);
    expect((await run(alice, `since=0&from=${after.cursor}`)).data.submissions).toEqual([]);
    expect((await run(bob)).data).toMatchObject({ claims: [], held: [], submissions: [] });
    expect((await call("/api/me/run?since=0")).status).toBe(401);
    expect((await run(alice, "since=x")).status).toBe(400);
  });

  it("tells a lapsed claim from a released one", async () => {
    await sync(many(2));
    const c = await claim(alice, { count: 1 });
    await env.DB.prepare("UPDATE claims SET created_at = created_at - 4000, expires_at = expires_at - 4000").run();
    expect((await run(alice)).data).toMatchObject({ held: [], claims: [{ lapsed: 1 }] });
    await env.DB.prepare("UPDATE claims SET expires_at = expires_at + 4000").run();
    await call("/api/agent/release", { token: alice.agent, body: { claim_ids: [c.data.claim_id] } });
    await env.DB.prepare("UPDATE claims SET created_at = created_at + 4000").run();
    expect((await run(alice)).data).toMatchObject({ held: [], claims: [{ lapsed: 0 }] });
  });

  it("reads only its own new rows", async () => {
    const plan = async (sql: string) => (await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).all<{ detail: string }>()).results.map((r) => r.detail).join("; ");
    expect(await plan("SELECT id FROM submissions WHERE user_id = 1 AND status IN ('reported','verified') AND id > 5 AND created_at >= 0 ORDER BY id LIMIT 9"))
      .toContain("submissions_user (user_id=? AND status=? AND rowid>?)");
  });
});

describe("community features", () => {
  const vote = (who: TestUser, id: number, slug: string) => call("/api/me/votes", { cookie: who.cookie, body: { marathon_id: id, project: slug } });

  it("claims by followed games, chosen projects and exact tiers", async () => {
    const owner = maintainer;
    const a = await project(owner, { slug: "alpha", repo_id: 101, platform: "handheld" });
    const b = await project(owner, { slug: "beta", repo_id: 102, platform: "console" });
    for (const p of [a, b])
      await call(`/api/sync/${p.slug}/report`, { token: p.sync, body: report([fn(1), fn(2, { size: 500 })]) });
        const claim = (body: object) => call("/api/agent/claim", { token: bob.agent, body });
    expect((await claim({ followed: true })).status).toBe(404);
    await call("/api/me/follows", { cookie: bob.cookie, body: { kind: "console", value: "console", follow: true } });
    const followed = await claim({ followed: true, tiers: [4], agent: "claude-code", model: "m" });
    expect(followed.data.project.slug).toBe("beta");
    expect(followed.data.tasks.map((t: { size: number }) => t.size)).toEqual([500]);
    expect((await claim({ projects: ["alpha"], tiers: [1] })).data.project.slug).toBe("alpha");
  });

  it("votes a marathon winner and sends every claim there", async () => {
    const owner = maintainer;
    const a = await project(owner, { slug: "alpha", repo_id: 101 });
    const b = await project(owner, { slug: "beta", repo_id: 102 });
    await call(`/api/sync/alpha/report`, { token: a.sync, body: report([fn(1)]) });
    await call(`/api/sync/beta/report`, { token: b.sync, body: report([fn(2)], { meta: { marathon: true, cover: "png" } }) });
    const t = Math.floor(Date.now() / 1000);
    const id = await env.DB.prepare("INSERT INTO marathons (starts_at, ends_at, vote_closes_at, created_at) VALUES (?,?,?,0) RETURNING id")
      .bind(t + 100, t + 86500, t + 100).first<number>("id");
        expect((await vote(bob, id!, "alpha")).status).toBe(409); // not opted in
    expect((await vote(bob, id!, "beta")).status).toBe(200);
    expect((await call("/api/me/votes", { cookie: bob.cookie })).data.votes[id!]).toBe("beta");

    await env.DB.prepare("UPDATE marathons SET starts_at = ?1, vote_closes_at = ?1 WHERE id = ?2").bind(t - 10, id).run();
    expect((await vote(bob, id!, "beta")).status).toBe(409);
    const claim = await call("/api/agent/claim", { token: bob.agent, body: { projects: ["alpha"] } });
    expect(claim.data.project.slug).toBe("beta");
    expect(claim.data.marathon.id).toBe(id);
    const skipped = await call("/api/agent/claim", { token: bob.agent, body: { projects: ["alpha"], skip_marathon: true } });
    expect(skipped.data.project.slug).toBe("alpha");

    clearMemo();
    const list = await call("/api/marathons");
    expect(list.data.marathons[0]).toMatchObject({ status: "live", participants: 1, agents_active: 1, winner: { slug: "beta" } });
    expect((await call("/api/pulse")).data.working.agents).toBe(2);
  });

  it("replaces the oldest agent token instead of refusing a new one", async () => {
    const tokens: string[] = [];
    for (let i = 0; i < 11; i++)
      tokens.push((await call("/api/me/tokens", { cookie: alice.cookie, body: { label: "t" } })).data.token);
    expect((await call("/api/agent/status", { token: alice.agent })).status).toBe(401);
    expect((await call("/api/agent/status", { token: tokens.at(-1)! })).status).toBe(200);
  });

  it("counts breakthroughs and maintainers on the leaderboard", async () => {
    const owner = maintainer;
    await call(`/api/sync/${p.slug}/report`, { token: p.sync, body: report([fn(1)]) });
    for (const u of [alice, bob]) {
      const c = (await call("/api/agent/claim", { token: u.agent, body: {} })).data;
      await call("/api/agent/submit", { token: u.agent, body: { claim_id: c.claim_id, results: [{ id: fn(1).id, outcome: "failed", reason: "nonmatching" }] } });
    }
    const c = (await call("/api/agent/claim", { token: owner.agent, body: { tiers: [1, 2, 3] } })).data;
    await call("/api/agent/submit", { token: owner.agent, body: { claim_id: c.claim_id, results: [{ id: fn(1).id, outcome: "matched" }] } });
    const s = await env.DB.prepare("SELECT id FROM submissions").first<number>("id");
    await accept(env.DB, [s!], "maintainer");
    clearMemo();
    const board = await call("/api/leaderboard?category=breakthroughs&window=24h");
    expect(board.data.leaderboard).toMatchObject([{ login: owner.login, breakthroughs: 1 }]);
    expect((await call("/api/me/stats", { cookie: owner.cookie })).data).toMatchObject({
      totals: { functions: 1, breakthroughs: 1 }, accepted: [{ size: 17, breakthrough: 1 }], shares: [{ functions: 1, bytes: 17, standing: 17, total_bytes: 17 }],
    });
    expect((await call(`/api/users/${owner.login}`)).data).toMatchObject({ days: [{ size: 17 }], projects: [{ bytes: 17, standing: 17 }] });
  });
});
