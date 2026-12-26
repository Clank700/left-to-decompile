import { Hono, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { gh } from "./github";
import { ApiError, b64url, now, randomToken, sha256Hex, unb64url, type Ctx, type Env, type User } from "./util";

const SESSION_SECONDS = 14 * 86400;
const USER_COLS = "u.id, u.github_id, u.login, u.avatar_url, u.suspended, u.public_profile";

const secure = (url: string) => new URL(url).protocol === "https:";
export const sessionCookie = (url: string) => (secure(url) ? "__Host-ltd" : "ltd");

async function aesKey(env: Env) {
  if (!env.SESSION_KEY) throw new ApiError(503, "auth_unconfigured", "Sign-in is not configured.");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.SESSION_KEY));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function seal(env: Env, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(text));
  return `${b64url(iv)}.${b64url(new Uint8Array(data))}`;
}

async function unseal(env: Env, sealed: string) {
  const [iv, data] = sealed.split(".");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv!) }, await aesKey(env), unb64url(data!));
  return new TextDecoder().decode(plain);
}

/** The signed-in user's GitHub token (no scopes: public data only). */
export async function githubToken(env: Env, sessionValue: string) {
  const row = await env.DB.prepare("SELECT gh_token_enc FROM sessions WHERE hash = ?")
    .bind(await sha256Hex(sessionValue))
    .first<{ gh_token_enc: string | null }>();
  if (!row?.gh_token_enc) throw new ApiError(401, "sign_in_again", "Please sign in again.");
  return unseal(env, row.gh_token_enc);
}

export async function sessionUser(db: D1Database, value: string | undefined) {
  if (!value) return null;
  return db
    .prepare(`SELECT ${USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?`)
    .bind(await sha256Hex(value), now())
    .first<User>();
}

/** Browser requests. Mutations must also be same-origin (CSRF). */
export const requireUser: MiddlewareHandler<Ctx> = async (c, next) => {
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.req.url).origin)
    throw new ApiError(403, "bad_origin");
  const user = await sessionUser(c.env.DB, getCookie(c, sessionCookie(c.req.url)));
  if (!user) throw new ApiError(401, "not_signed_in", "Sign in with GitHub first.");
  if (user.suspended) throw new ApiError(403, "suspended", "This account is suspended.");
  c.set("user", user);
  await next();
};

export const bearer = (header: string | undefined) => header?.match(/^Bearer ([A-Za-z0-9._-]{20,4096})$/)?.[1];

/** Agent requests authenticate with a scoped, expiring token and never a cookie. */
export const requireAgent: MiddlewareHandler<Ctx> = async (c, next) => {
  const token = bearer(c.req.header("authorization"));
  if (!token?.startsWith("ltd_agent_")) throw new ApiError(401, "bad_token", "Send your LTD agent token as a Bearer token.");
  const row = await c.env.DB.prepare(
    `SELECT ${USER_COLS}, t.project_id AS token_project FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.hash = ? AND t.kind = 'agent' AND t.revoked_at IS NULL AND t.expires_at > ?`,
  )
    .bind(await sha256Hex(token), now())
    .first<User & { token_project: number | null }>();
  if (!row) throw new ApiError(401, "bad_token", "Token is invalid, revoked or expired.");
  if (row.suspended) throw new ApiError(403, "suspended", "This account is suspended.");
  c.set("user", row);
  c.set("tokenProject", row.token_project);
  await next();
};

export async function createSession(env: Env, userId: number, ghToken: string | null) {
  const value = randomToken();
  await env.DB.prepare("INSERT INTO sessions (hash, user_id, expires_at, gh_token_enc) VALUES (?,?,?,?)")
    .bind(await sha256Hex(value), userId, now() + SESSION_SECONDS, ghToken ? await seal(env, ghToken) : null)
    .run();
  return value;
}

export const authRoutes = new Hono<Ctx>()
  .get("/login", async (c) => {
    if (!c.env.GITHUB_CLIENT_ID || !c.env.SESSION_KEY) throw new ApiError(503, "auth_unconfigured", "Sign-in is not configured.");
    const state = randomToken(16);
    const verifier = randomToken(32);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    setCookie(c, "ltd_oauth", `${state}.${verifier}`, { httpOnly: true, secure: secure(c.req.url), sameSite: "Lax", path: "/auth", maxAge: 600 });
    const q = new URLSearchParams({
      client_id: c.env.GITHUB_CLIENT_ID,
      redirect_uri: `${new URL(c.req.url).origin}/auth/callback`,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
      // No scope: identity and public data only.
    });
    return c.redirect(`https://github.com/login/oauth/authorize?${q}`);
  })
  .get("/callback", async (c) => {
    const [state, verifier] = (getCookie(c, "ltd_oauth") ?? "").split(".");
    deleteCookie(c, "ltd_oauth", { path: "/auth" });
    const code = c.req.query("code");
    if (!code || !state || !verifier || c.req.query("state") !== state) return c.redirect("/?signin=failed");

    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: c.env.GITHUB_CLIENT_ID,
        client_secret: c.env.GITHUB_CLIENT_SECRET,
        code,
        code_verifier: verifier,
        redirect_uri: `${new URL(c.req.url).origin}/auth/callback`,
      }),
    });
    const { access_token } = await res.json<{ access_token?: string }>();
    if (!access_token) return c.redirect("/?signin=failed");
    const me = await gh<{ id: number; login: string; avatar_url: string }>(c.env, "/user", access_token);

    const user = await c.env.DB.prepare(
      `INSERT INTO users (github_id, login, avatar_url, created_at) VALUES (?,?,?,?)
       ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, avatar_url = excluded.avatar_url
       RETURNING id`,
    )
      .bind(me.id, me.login, me.avatar_url, now())
      .first<{ id: number }>();
    const value = await createSession(c.env, user!.id, access_token);
    setCookie(c, sessionCookie(c.req.url), value, {
      httpOnly: true, secure: secure(c.req.url), sameSite: "Lax", path: "/", maxAge: SESSION_SECONDS,
    });
    return c.redirect("/contribute");
  })
  .post("/logout", requireUser, async (c) => {
    const name = sessionCookie(c.req.url);
    await c.env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha256Hex(getCookie(c, name)!)).run();
    deleteCookie(c, name, { path: "/", secure: secure(c.req.url) });
    return c.json({ ok: true });
  });
