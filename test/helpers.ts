import { env as raw } from "cloudflare:workers";
import { createSession } from "../src/worker/auth";
import { app } from "../src/worker/index";
import { mintToken } from "../src/worker/routes/me";
import type { Env } from "../src/worker/util";

export const env = raw as unknown as Env;
export const ORIGIN = "https://ltd.test";
export const REV = "a".repeat(40);
export const hex = (n: number, len: number) => n.toString(16).padStart(len, "0");

export async function reset() {
  await env.DB.batch(
    ["users", "sessions", "tokens", "projects", "tasks", "claims", "submissions", "attempts", "snapshots", "audit", "follows", "marathons", "marathon_votes"].map((t) =>
      env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  await env.DB.prepare("UPDATE settings SET value = 'open' WHERE key = 'intake'").run();
}

export async function user(githubId: number, login = `user${githubId}`) {
  const id = await env.DB.prepare("INSERT INTO users (github_id, login, created_at) VALUES (?,?,0) RETURNING id")
    .bind(githubId, login)
    .first<number>("id");
  const agent = await mintToken(env.DB, "agent", id!, null, "test", 1);
  const session = await createSession(env, id!, "gho_test");
  return { id: id!, githubId, login, agent: agent.token, cookie: `__Host-ltd=${session}` };
}
export type TestUser = Awaited<ReturnType<typeof user>>;

export async function project(maintainer: TestUser, over: Record<string, unknown> = {}) {
  const p = {
    slug: "fixture", name: "Fixture", summary: "s", repo_id: 99, repo_full_name: "owner/fixture", default_branch: "main",
    target: "v1", platform: "test", arch: "mips", compiler: "clang", maintainer_id: maintainer.id, terms_version: "x",
    terms_accepted_at: 0, status: "approved", legal_basis: "original", max_active_tasks: 100, created_at: 0, ...over,
  };
  const keys = Object.keys(p);
  const id = await env.DB.prepare(`INSERT INTO projects (${keys}) VALUES (${keys.map(() => "?")}) RETURNING id`)
    .bind(...Object.values(p))
    .first<number>("id");
  const sync = await mintToken(env.DB, "sync", maintainer.id, id!, "test", 1);
  return { id: id!, slug: p.slug as string, sync: sync.token };
}

export const fn = (n: number, over: Partial<{ unit: string; size: number; matched: boolean; fingerprint: string }> = {}) => ({
  id: hex(n, 32), unit: hex(n, 16), size: 16 + n, matched: false, fingerprint: hex(n, 16), ...over,
});

export const report = (functions: ReturnType<typeof fn>[], over: Record<string, unknown> = {}) => ({
  schema: "ltd.report/1", target: "v1", revision: REV, committed_at: 1000, functions, remove: [], final: true, ...over,
});

export async function call(path: string, opts: { token?: string; cookie?: string; body?: unknown; method?: string; origin?: string | null } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) {
    headers.cookie = opts.cookie;
    if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  }
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  // Like the exporter: a report is compared with the newest copy unless the test says otherwise.
  const synced = path.match(/^\/api\/sync\/([^/]+)\/report$/)?.[1];
  const body = synced && opts.body && !("based_on" in (opts.body as object))
    ? { ...(opts.body as object), based_on: await env.DB.prepare("SELECT sync_revision FROM projects WHERE slug = ?").bind(synced).first("sync_revision") }
    : opts.body;
  const res = await app.request(
    `${ORIGIN}${path}`,
    { method: opts.method ?? (opts.body === undefined ? "GET" : "POST"), headers, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
  );
  return { status: res.status, data: (await res.json()) as any };
}
