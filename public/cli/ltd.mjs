#!/usr/bin/env node
// Left to Decompile agent CLI (protocol v1). Node 20+, no dependencies.
// It only talks to the LTD server and reads the objdiff report you point it at:
// it runs no repository code and downloads nothing.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Throw rather than process.exit(): exiting with a request open crashes Node on Windows.
process.on("uncaughtException", (error) => {
  process.stderr.write(`ltd: ${error.message}\n`);
  process.exitCode = 1;
});
const fail = (message) => {
  throw new Error(message);
};

const [command, ...rest] = process.argv.slice(2);
const args = {};
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith("--")) fail(`unexpected argument ${rest[i]}`);
  const key = rest[i].slice(2);
  args[key] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
}

const usage = "usage: ltd.mjs claim|resolve|heartbeat|submit|pr|release|status [options]  (see /docs)";
if (!command || command === "help") {
  console.log(usage);
} else {
const base = process.env.LTD_URL ?? fail("set LTD_URL");
const token = process.env.LTD_TOKEN ?? fail("set LTD_TOKEN");
const url = new URL(base);
if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) fail("LTD_URL must use https");

async function api(path, payload) {
  const res = await fetch(new URL(`/api/agent/${path}`, url), {
    method: payload ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, ...(payload && { "content-type": "application/json" }) },
    body: payload && JSON.stringify(payload),
    redirect: "error",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) fail(`${res.status} ${data.error ?? ""} ${data.message ?? ""}`.trim());
  return data;
}

const out = (value) => console.log(JSON.stringify(value, null, 2));
const need = (name) => (typeof args[name] === "string" ? args[name] : fail(`--${name} is required`));
const int = (name) => (args[name] === undefined ? undefined : Number.parseInt(need(name), 10));
const list = (name) => need(name).split(",").map((s) => s.trim()).filter(Boolean);

/** Map opaque task ids back to local unit and symbol names. */
function localNames(path, target) {
  const names = new Map();
  for (const unit of JSON.parse(readFileSync(path, "utf8")).units ?? [])
    for (const f of unit.functions ?? []) {
      const id = createHash("sha256").update(`${target}\0${unit.name}\0${f.name}`).digest("hex").slice(0, 32);
      names.set(id, { unit_name: unit.name, symbol: f.name });
    }
  return names;
}

const commands = {
  async claim() {
    const claim = await api("claim", {
      project: args.project,
      projects: args.projects === undefined ? undefined : list("projects"),
      followed: args.followed ? true : undefined,
      skip_marathon: args["skip-marathon"] ? true : undefined,
      count: int("count"),
      min_tier: int("min-tier"),
      max_tier: int("max-tier"),
      tiers: args.tiers === undefined ? undefined : list("tiers").map(Number),
      model: args.model,
      effort: args.effort,
      agent: args.agent,
    });
    out(claim);
  },

  /** Local names for functions already claimed. Claiming again would reserve more work. */
  async resolve() {
    const report = need("report");
    const { active } = await api("status");
    const names = new Map();
    out(active.map((t) => {
      if (!names.has(t.target)) names.set(t.target, localNames(report, t.target));
      return { claim_id: t.claim_id, project: t.project, id: t.id, size: t.size, ...(names.get(t.target).get(t.id) ?? { symbol: null }) };
    }));
  },

  async heartbeat() {
    for (;;) {
      const { active } = await api("status");
      const ids = [...new Set(active.map((t) => t.claim_id))];
      if (!ids.length) return out({ live: [] });
      out(await api("heartbeat", { claim_ids: ids.slice(0, 20) }));
      if (!args.watch) return;
      await new Promise((resolve) => setTimeout(resolve, 10 * 60_000));
    }
  },

  async submit() {
    const outcome = ["matched", "failed", "released"].filter((o) => args[o] !== undefined);
    if (outcome.length !== 1) fail("give exactly one of --matched, --failed or --released");
    const results = list(outcome[0]).map((id) => ({
      id,
      outcome: outcome[0],
      reason: args.reason,
      duration_s: int("seconds"),
      tokens_in: int("tokens-in"),
      tokens_out: int("tokens-out"),
    }));
    out(await api("submit", { claim_id: need("claim"), results }));
  },

  async pr() {
    out(await api("pr", { claim_id: need("claim"), pr_number: int("number") ?? fail("--number is required") }));
  },

  async release() {
    out(await api("release", { claim_ids: [need("claim")] }));
  },

  async status() {
    out(await api("status"));
  },
};

await (commands[command] ?? (() => fail(usage)))();
}
