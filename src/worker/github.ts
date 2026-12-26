import { ApiError, unb64url, type Env } from "./util";

const API = "https://api.github.com";

/** Public-data requests. A user token or the app's client credentials raise the rate limit. */
export async function gh<T>(env: Env, path: string, userToken?: string): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "left-to-decompile",
    "x-github-api-version": "2022-11-28",
  };
  if (userToken) headers.authorization = `Bearer ${userToken}`;
  else if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)
    headers.authorization = `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`;
  const res = await fetch(`${API}${path}`, { headers });
  if (res.status === 404) throw new ApiError(404, "github_not_found", "GitHub could not find that resource.");
  if (!res.ok) throw new ApiError(503, "github_unavailable", `GitHub request failed (${res.status}).`);
  return res.json<T>();
}

export interface Repo {
  id: number;
  full_name: string;
  private: boolean;
  fork: boolean;
  archived?: boolean;
  description?: string | null;
  topics?: string[];
  default_branch: string;
  pushed_at: string;
  license: { spdx_id: string } | null;
  permissions?: { admin?: boolean };
}

export interface Pull {
  merged: boolean;
  updated_at?: string;
  state: "open" | "closed";
  body: string | null;
  commits?: number;
  merge_commit_sha: string | null;
  user: { id: number } | null;
  base: { ref: string; repo: { id: number } };
}

const OIDC_ISSUER = "https://token.actions.githubusercontent.com";

export interface OidcClaims {
  iss: string;
  aud: string;
  exp: number;
  nbf?: number;
  repository_id: string;
  ref: string;
  sha: string;
  event_name: string;
}

type Jwk = JsonWebKey & { kid: string };
let jwksCache: { at: number; keys: Jwk[] } | undefined;

async function fetchJwks(): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(`${OIDC_ISSUER}/.well-known/jwks`);
  if (!res.ok) throw new ApiError(503, "oidc_keys_unavailable");
  const { keys } = await res.json<{ keys: Jwk[] }>();
  jwksCache = { at: Date.now(), keys };
  return keys;
}

/**
 * Verify a GitHub Actions OIDC token. It proves which repository, ref and commit
 * a workflow ran for, so projects need no stored sync secret.
 */
export async function verifyActionsToken(
  jwt: string,
  audience: string,
  keys: () => Promise<Jwk[]> = fetchJwks,
): Promise<OidcClaims> {
  const bad = () => new ApiError(401, "bad_oidc_token");
  const [h, p, s, extra] = jwt.split(".");
  if (!h || !p || !s || extra !== undefined) throw bad();
  const decode = (part: string) => JSON.parse(new TextDecoder().decode(unb64url(part)));
  let header: { alg: string; kid: string };
  let claims: OidcClaims;
  try {
    header = decode(h);
    claims = decode(p);
  } catch {
    throw bad();
  }
  if (header.alg !== "RS256") throw bad();
  const jwk = (await keys()).find((k) => k.kid === header.kid);
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64url(s), new TextEncoder().encode(`${h}.${p}`));
  const t = Math.floor(Date.now() / 1000);
  if (!ok || claims.iss !== OIDC_ISSUER || claims.aud !== audience || !(claims.exp > t) || (claims.nbf ?? 0) > t + 60)
    throw bad();
  return claims;
}
