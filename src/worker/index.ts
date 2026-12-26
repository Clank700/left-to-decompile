import { Hono } from "hono";
import { authRoutes } from "./auth";
import { settle } from "./marathon";
import { adminRoutes } from "./routes/admin";
import { agentRoutes } from "./routes/agent";
import { maintainRoutes } from "./routes/maintain";
import { meRoutes } from "./routes/me";
import { publicRoutes } from "./routes/public";
import { syncRoutes } from "./routes/sync";
import { expireSubmissions } from "./submit";
import { ApiError, now, type Ctx, type Env } from "./util";
import { reconcile } from "./verify";

export const app = new Hono<Ctx>();

app.use(async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
});

app.route("/auth", authRoutes);
app.route("/api/me", meRoutes);
app.route("/api/agent", agentRoutes);
app.route("/api/sync", syncRoutes);
app.route("/api/maintain", maintainRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api", publicRoutes);

app.notFound((c) => c.json({ error: "not_found" }, 404));

app.onError((error, c) => {
  if (error instanceof ApiError) return c.json({ error: error.code, message: error.message }, error.status);
  const message = String(error?.message ?? error);
  console.error("unhandled", message);
  // D1 refuses queries once a daily free-plan quota is spent: defer, never pay.
  if (/D1_ERROR.*(limit|quota)/i.test(message))
    return c.json({ error: "quota_exhausted", message: "Daily free-tier capacity is used up. Try again after 00:00 UTC." }, 503);
  return c.json({ error: "internal" }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env) {
    await expireSubmissions(env.DB);
    await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()).run();
    await settle(env.DB);
    await reconcile(env);
  },
} satisfies ExportedHandler<Env>;
