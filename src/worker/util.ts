import type { Context } from "hono";
import type { z } from "zod";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  SESSION_KEY?: string;
  /** Comma-separated GitHub numeric user ids. */
  ADMIN_GITHUB_IDS?: string;
}

export interface User {
  id: number;
  github_id: number;
  login: string;
  avatar_url: string | null;
  suspended: number;
  public_profile: number;
}

export type Ctx = { Bindings: Env; Variables: { user: User; tokenProject: number | null } };

export class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
    public code: string,
    message = code,
  ) {
    super(message);
  }
}

export const now = () => Math.floor(Date.now() / 1000);

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64url(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

const MAX_BODY = 128 * 1024;

/** Stop reading as soon as the limit is passed, rather than buffering first. */
async function boundedText(req: Request) {
  const tooLarge = () => new ApiError(413, "body_too_large");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw tooLarge();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of req.body ?? []) {
    if ((size += chunk.byteLength) > MAX_BODY) throw tooLarge();
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  if (!c.req.header("content-type")?.startsWith("application/json"))
    throw new ApiError(400, "bad_content_type", "Send application/json");
  const text = await boundedText(c.req.raw);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "bad_json");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new ApiError(400, "invalid", `${issue.path.join(".") || "body"}: ${issue.message}`);
  }
  return parsed.data;
}

export const isAdmin = (env: Env, user: User) =>
  (env.ADMIN_GITHUB_IDS ?? "").split(",").map((s) => s.trim()).includes(String(user.github_id));

export async function audit(db: D1Database, actor: number | null, action: string, subject: string) {
  await db.prepare("INSERT INTO audit (actor_id, action, subject, at) VALUES (?,?,?,?)").bind(actor, action, subject, now()).run();
}
