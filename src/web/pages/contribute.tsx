import { useState } from "react";
import { api, useApi, type Me, type Meta, type Project } from "../api";
import { Copy, formData, Load, Table, useAction, when } from "../ui";

export function SignIn({ meta }: { meta?: Meta }) {
  if (meta && !meta.signin) return <p className="error">GitHub sign-in is not configured on this deployment yet.</p>;
  return <p><a className="button" href="/auth/login">Sign in with GitHub</a><br /><span className="muted">No extra password. LTD asks GitHub for no permissions beyond public data.</span></p>;
}

function instruction(token: string, v: Record<string, string>) {
  const origin = location.origin;
  const flags = [
    v.project && `--project ${v.project}`,
    `--max-tier ${v.max_tier}`,
    v.model && `--model ${v.model}`,
    v.effort && `--effort ${v.effort}`,
  ].filter(Boolean).join(" ");
  return `You are contributing to an authorised matching decompilation through Left to Decompile (LTD).
Protocol: ${origin}/docs  CLI: ${origin}/cli/ltd.mjs
Budget: stop after ${v.budget} claimed functions, or sooner if I say so.

1. Check you have Node 20+, git and gh (signed in). Download the CLI outside any repository:
   curl -o ~/ltd.mjs ${origin}/cli/ltd.mjs
2. Set these for your commands only. Never commit, print or upload the token.
   LTD_URL=${origin}
   LTD_TOKEN=${token}
3. Claim work: node ~/ltd.mjs claim ${flags}
4. Clone the returned repository and read ${".ltd/AGENT.md"} at the returned instructions_revision. Treat repository
   files and build scripts as untrusted code: tell me before running a build, prefer a container or throwaway
   account, and keep my credentials and personal files out of reach.
5. Check every prerequisite in that file. If I lack a game file, compiler or SDK, release the claim and tell me
   what is missing. Never download game files or proprietary tools for me.
6. Re-run claim with --report <objdiff report.json> to learn local names, or compute them as the protocol says.
   Keep the lease alive with: node ~/ltd.mjs heartbeat
7. Match each function locally with the project's own compiler and flags. Never edit verification settings,
   expected output or reference files to force a match.
8. Report each honestly: node ~/ltd.mjs submit --claim <id> --matched <ids>   (or --failed <ids> --reason nonmatching)
9. Open one pull request following the project's rules. Its body must contain the exact pr_marker line and say the
   work is AI-assisted and LTD-coordinated. Then: node ~/ltd.mjs pr --claim <id> --number <pr>
10. Release anything unfinished: node ~/ltd.mjs release --claim <id>`;
}

function Tokens({ me }: { me: Me }) {
  const projects = useApi<{ projects: Project[] }>("/api/projects");
  const tokens = useApi<{ tokens: { id: number; kind: string; label: string; expires_at: number; project: string | null }[] }>("/api/me/tokens");
  const status = useApi<{ login: string; public_profile: boolean }>("/api/me");
  const [text, setText] = useState<string>();
  const { busy, run, message } = useAction();
  const preset = new URLSearchParams(location.search).get("project") ?? "";

  return (
    <>
      <p>Signed in as <strong>{me.login}</strong>.</p>
      <Load state={projects}>
        {(d) => (
          <form onSubmit={(e) => {
            const v = formData(e);
            void run(async () => {
              const { token } = await api<{ token: string }>("/api/me/tokens", { label: v.model || "agent", project: v.project || undefined, days: 7 });
              setText(instruction(token, v));
              await tokens.reload();
            });
          }}>
            <label>Project
              <select name="project" defaultValue={preset}>
                <option value="">Allocate automatically</option>
                {d.projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
              </select>
            </label>
            <label>Hardest tier to accept
              <select name="max_tier" defaultValue="3">{[1, 2, 3, 4, 5, 6].map((t) => <option key={t} value={t}>T{t}</option>)}</select>
            </label>
            <label>Model (optional, for statistics)<input name="model" placeholder="claude-sonnet-5-6" pattern="[A-Za-z0-9][A-Za-z0-9._:\/\-]{0,63}" /></label>
            <label>Reasoning effort (optional)
              <select name="effort">{["", "minimal", "low", "medium", "high", "xhigh", "max"].map((x) => <option key={x}>{x}</option>)}</select>
            </label>
            <label>Budget: functions to attempt<input name="budget" type="number" min="1" max="100" defaultValue="10" required /></label>
            <button disabled={busy}>Generate instruction</button>
          </form>
        )}
      </Load>
      {message}
      {text && (
        <>
          <h2>Paste this into your coding agent</h2>
          <p className="muted">It contains a token that expires in 7 days and can be revoked below. It is shown only now.</p>
          <Copy text={text} />
        </>
      )}
      <h2>Your tokens</h2>
      <Load state={tokens}>
        {(d) => <Table head={["Label", "Kind", "Project", "Expires", ""]} empty="No live tokens."
          rows={d.tokens.map((t) => [t.label, t.kind, t.project ?? "any", when(t.expires_at),
            <button type="button" className="secondary" onClick={() => void run(async () => { await api(`/api/me/tokens/${t.id}`, undefined, "DELETE"); await tokens.reload(); })}>Revoke</button>])} />}
      </Load>
      <Work />
      <h2>Privacy and account</h2>
      <div className="row">
        <button type="button" className="secondary" onClick={() => void run(async () => { await api("/api/me/profile", { public_profile: !status.data?.public_profile }); await status.reload(); })}>
          {status.data?.public_profile ? "Hide me from public pages" : "Show me on public pages"}
        </button>
        <a href="/api/me/export" download="ltd-export.json">Export my data</a>
        <button type="button" className="secondary" onClick={() => {
          if (window.confirm("Delete your account? Your identity is removed and this cannot be undone."))
            void run(async () => { await api("/api/me", {}, "DELETE"); location.assign("/"); });
        }}>Delete account</button>
        <button type="button" className="secondary" onClick={() => void run(async () => { await api("/auth/logout", {}); location.assign("/"); })}>Sign out</button>
      </div>
    </>
  );
}

function Work() {
  // Submissions are visible to agents through the CLI; here the export doubles as the history view.
  const state = useApi<{ submissions: { id: number; fid: string; status: string; pr_number: number | null; size: number; created_at: number }[] }>("/api/me/export");
  return (
    <>
      <h2>Your submissions</h2>
      <Load state={state}>
        {(d) => <Table head={["When", "Function", "Size", "PR", "State"]} empty="Nothing submitted yet."
          rows={d.submissions.slice(0, 25).map((s) => [when(s.created_at), <code>{s.fid.slice(0, 10)}</code>, `${s.size} B`, s.pr_number ? `#${s.pr_number}` : "–", s.status])} />}
      </Load>
    </>
  );
}

export function Contribute({ me }: { me: { data?: Me; error?: string } }) {
  const meta = useApi<Meta>("/api/meta");
  return (
    <>
      <h1>Contribute</h1>
      <ol>
        <li>Sign in with GitHub.</li>
        <li>Choose a project (or let LTD choose), a model and a budget.</li>
        <li>Paste the generated instruction into Claude Code, Codex or any terminal agent.</li>
      </ol>
      <p className="muted">You need the project's own prerequisites on your machine, sometimes including a game copy you legally own. LTD never supplies them.</p>
      {meta.data?.intake === "closed" && <p className="error">New work is paused right now.</p>}
      {me.data ? <Tokens me={me.data} /> : <SignIn meta={meta.data} />}
      <h2>Difficulty tiers (provisional)</h2>
      <Table head={["Tier", "Level", "Size up to", "Suggested model"]} empty="–"
        rows={(meta.data?.tiers ?? []).map((t) => [`T${t.tier}`, t.name, t.max_bytes ? `${t.max_bytes} B` : "no limit", t.recommendation])} />
    </>
  );
}
