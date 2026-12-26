/** Measures D1 rows per operation, the figure free-tier capacity rests on. */
import { beforeEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { clearMemo } from "../src/worker/routes/public";
import { env, fn, ORIGIN, project, report, reset, user } from "./helpers";

beforeEach(async () => {
  await reset();
  clearMemo();
});

function metered(db: D1Database) {
  const total = { read: 0, written: 0, statements: 0 };
  const add = (r: { meta?: { rows_read?: number; rows_written?: number } }) => {
    total.read += r.meta?.rows_read ?? 0;
    total.written += r.meta?.rows_written ?? 0;
    total.statements++;
  };
  const wrap = (s: D1PreparedStatement): any => ({
    raw: s,
    bind: (...v: unknown[]) => wrap(s.bind(...v)),
    all: async () => { const r = await s.all(); add(r); return r; },
    run: async () => { const r = await s.run(); add(r); return r; },
    first: async (column?: string) => {
      const r = await s.all<Record<string, unknown>>();
      add(r);
      const row = r.results[0] ?? null;
      return column && row ? row[column] : row;
    },
  });
  return {
    total,
    db: {
      prepare: (sql: string) => wrap(db.prepare(sql)),
      batch: async (list: any[]) => { const r = await db.batch(list.map((s) => s.raw)); r.forEach(add); return r; },
    } as unknown as D1Database,
  };
}

it("keeps each agent operation within its row budget", async () => {
  const owner = await user(1);
  const p = await project(owner, { max_active_tasks: 500 });
  const functions = Array.from({ length: 2000 }, (_, i) => fn(i + 1, { size: 16 + (i % 400) }));
  const meter = metered(env.DB);
  const results: Record<string, { status: number; read: number; written: number; statements: number; data: any }> = {};
  const run = async (name: string, path: string, token: string, body?: unknown) => {
    Object.assign(meter.total, { read: 0, written: 0, statements: 0 });
    const res = await app.request(`${ORIGIN}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, { ...env, DB: meter.db });
    results[name] = { status: res.status, ...meter.total, data: await res.json() };
    return results[name]!.data;
  };

  for (let i = 0; i < 10; i++) {
    const chunk = functions.slice(i * 200, i * 200 + 200);
    await run("sync 200 new", `/api/sync/${p.slug}/report`, p.sync, report(chunk, { final: i === 9, based_on: null }));
  }
  const claim = await run("claim 3 of 2000", "/api/agent/claim", owner.agent, { count: 3, max_tier: 6 });
  await run("claim, nothing open", "/api/agent/claim", owner.agent, { count: 3, tiers: [6] });
  await run("heartbeat", "/api/agent/heartbeat", owner.agent, { claim_ids: [claim.claim_id] });
  await run("submit 3", "/api/agent/submit", owner.agent, {
    claim_id: claim.claim_id, results: claim.tasks.map((t: { id: string }) => ({ id: t.id, outcome: "matched" })),
  });
  await run("status", "/api/agent/status", owner.agent);
  await run("public pulse", "/api/pulse", owner.agent);
  await run("public projects", "/api/projects", owner.agent);

  for (const r of Object.values(results)) expect(r.status).toBe(200);
  // Generous ceilings: they exist to catch a lost index or an accidental scan.
  expect(results["claim 3 of 2000"]!.read).toBeLessThan(300);
  expect(results["claim 3 of 2000"]!.written).toBeLessThan(40);
  expect(results["submit 3"]!.written).toBeLessThan(60);
  expect(results["public pulse"]!.read).toBeLessThan(100);
});

it("refreshes a contributor's run from its new rows only", async () => {
  const owner = await user(1), who = await user(2), p = await project(owner, { max_active_tasks: 500 });
  const old = env.DB.prepare(`INSERT INTO submissions (project_id, fid, fingerprint, user_id, claim_id, size, tier, tier_version, status, pr_number, created_at, updated_at)
    VALUES (?, ?, 'x', ?, 'old', 16, 1, 1, 'reported', 1, 1, 1)`);
  await env.DB.batch(Array.from({ length: 500 }, (_, i) => old.bind(p.id, i.toString(16).padStart(32, "0"), who.id)));
  const post = (path: string, token: string, body: unknown) =>
    app.request(`${ORIGIN}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }, env);
  await post(`/api/sync/${p.slug}/report`, p.sync, report(Array.from({ length: 50 }, (_, i) => fn(i + 1000, { size: 20 })), { based_on: null }));
  // A large game: 500 results already waiting stay within one account's share of it.
  await env.DB.prepare(`UPDATE projects SET stats_json = json_set(stats_json, '$.total', 4000)`).run();
  for (let i = 0; i < 2; i++) await post("/api/agent/claim", who.agent, { count: 10 });
  const meter = metered(env.DB);
  const get = async (query: string) => {
    meter.total.read = 0;
    const res = await app.request(`${ORIGIN}/api/me/run?${query}`, { headers: { cookie: who.cookie } }, { ...env, DB: meter.db });
    return { data: (await res.json()) as any, read: meter.total.read };
  };
  const whole = await get("since=0&from=0"), next = await get(`since=0&from=${whole.data.cursor}`);
  expect([whole.data.held.length, whole.data.submissions.length]).toEqual([20, 500]);
  expect(next.data.submissions).toEqual([]);
  // Measured 1,061 and 63.
  expect(whole.read).toBeLessThan(1300);
  expect(next.read).toBeLessThan(100);
});
