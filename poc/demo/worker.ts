/**
 * Local role play only: the real app with GitHub faked, so one person can sign in
 * as a maintainer or a contributor on their own computer. Never deployed: it is
 * reachable only through poc/demo/wrangler.jsonc and refuses any other host.
 */
import { app } from "../../src/worker/index";
import type { Env } from "../../src/worker/util";

type DemoEnv = Env & { SANDBOX_PATH: string };

const PEOPLE: Record<string, { id: number; login: string }> = {
  maintainer: { id: 1, login: "demo-maintainer" },
  contributor: { id: 2, login: "demo-contributor" },
};
const REPO = "demo/bkgr-sandbox";

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const who = request.headers.get("authorization")?.replace("Bearer demo-", "") ?? "";
  if (url.host === "github.com") {
    const { code } = await request.json<{ code: string }>();
    return Response.json({ access_token: `demo-${code}` });
  }
  if (url.host !== "api.github.com") return realFetch(request);
  if (url.pathname === "/user" && PEOPLE[who]) return Response.json({ ...PEOPLE[who], avatar_url: null });
  if (url.pathname === `/repos/${REPO}`)
    return Response.json({
      id: 1001, full_name: REPO, private: false, fork: false, default_branch: "main",
      pushed_at: new Date().toISOString(), license: null, permissions: { admin: who === "maintainer" },
    });
  if (url.pathname === "/user/repos")
    return Response.json(who === "maintainer" ? [{ full_name: REPO, private: false, fork: false, description: "Practice copy", topics: ["gba"], permissions: { admin: true } }] : []);
  if (url.pathname === `/repos/${REPO}/pulls`) return Response.json([]);
  return new Response("not found", { status: 404 });
}) as typeof fetch;

const signInPage = (back: string) => `<!doctype html><meta charset="utf-8"><title>Demo sign-in</title>
<body style="font:18px system-ui;max-width:32rem;margin:4rem auto">
<h1>Demo sign-in</h1><p>This stands in for GitHub. Nothing leaves this computer.</p>
<p><a href="${back}&code=maintainer">Sign in as the maintainer</a> (controls ${REPO}, is also the LTD admin)</p>
<p><a href="${back}&code=contributor">Sign in as a contributor</a> (does not control the repository)</p>`;

export default {
  async fetch(request: Request, env: DemoEnv, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) return new Response("local only", { status: 403 });
    if (url.pathname === "/auth/demo") {
      const state = encodeURIComponent(url.searchParams.get("state") ?? "");
      return new Response(signInPage(`/auth/callback?state=${state}`), { headers: { "content-type": "text/html" } });
    }
    const response = await app.fetch(request, env, ctx);
    const location = response.headers.get("location");
    if (location?.startsWith("https://github.com/login/oauth/authorize")) {
      const headers = new Headers(response.headers);
      headers.set("location", `/auth/demo?state=${new URL(location).searchParams.get("state")}`);
      return new Response(null, { status: 302, headers });
    }
    // The sandbox is a folder on this computer, so there is nowhere to push.
    if (url.pathname === "/api/agent/claim" && response.ok) {
      const claim = await response.json<{ project?: { repository: string } }>();
      if (claim.project) claim.project.repository = env.SANDBOX_PATH;
      return Response.json(claim);
    }
    return response;
  },
};
