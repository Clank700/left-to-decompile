import { useState } from "react";
import { api, useApi, type Me, type Meta, type Stats } from "../api";
import { Copy, formData, Load, percent, Table, useAction, User } from "../ui";
import { SignIn } from "./contribute";

interface Mine {
  slug: string; name: string; status: string; review_note: string | null; paused: number; lock_unit: number; max_active_tasks: number;
  repo_full_name: string; target: string; last_revision: string | null; stats: Stats | null;
}

const onboarding = (slug: string, target: string) =>
  `Add the minimal Left to Decompile integration to this repository.
Follow ${location.origin}/integration/ONBOARDING.md exactly. Project slug: ${slug}. Target: ${target}. Server: ${location.origin}.
Open a pull request for me to review. Do not change how the project compiles.`;

function Submissions({ slug }: { slug: string }) {
  const state = useApi<{ repository: string; submissions: { id: number; unit: string; size: number; tier: number; status: string; pr_number: number | null; login: string }[] }>(`/api/maintain/projects/${slug}/submissions`);
  const { busy, run, message } = useAction();
  const decide = (id: number, decision: string) =>
    void run(async () => { await api(`/api/maintain/projects/${slug}/submissions/${id}`, { decision }); await state.reload(); });
  return (
    <>
      {message}
      <Load state={state}>
        {(d) => <Table head={["Contributor", "Size", "Tier", "State", "PR", ""]} empty="Nothing waiting for review."
          rows={d.submissions.map((s) => [<User login={s.login} />, `${s.size} B`, `T${s.tier}`, s.status,
            s.pr_number ? <a href={`https://github.com/${d.repository}/pull/${s.pr_number}`} rel="noreferrer">#{s.pr_number}</a> : "–",
            <span className="row">
              <button type="button" disabled={busy} onClick={() => decide(s.id, "accept")}>Attest and accept</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => decide(s.id, "reject")}>Reject</button>
            </span>])} />}
      </Load>
    </>
  );
}

function Manage({ p, reload }: { p: Mine; reload: () => Promise<void> }) {
  const [token, setToken] = useState<string>();
  const [info, setInfo] = useState<string>();
  const { busy, run, message } = useAction();
  const act = (path: string, body: object, after?: (r: any) => void) =>
    void run(async () => { const r = await api(`/api/maintain/projects/${p.slug}${path}`, body); after?.(r); await reload(); });
  return (
    <section className="panel">
      <h2>{p.name} <span className="muted">· {p.status}{p.paused ? " · paused" : ""}</span></h2>
      {p.review_note && <p>Reviewer note: {p.review_note}</p>}
      <p className="muted">{p.repo_full_name} · {p.target} · {p.stats ? `${percent(p.stats.matched_bytes, p.stats.total_bytes)} matched, ${p.stats.total} functions` : "not synchronised yet"}</p>
      <p>1. Add the integration with your agent:</p>
      <Copy text={onboarding(p.slug, p.target)} />
      <p>2. Synchronise from CI (no secret needed) or with a sync token:</p>
      <div className="row">
        <button type="button" className="secondary" disabled={busy} onClick={() => act("/sync-token", { label: "maintainer" }, (r) => setToken(r.token))}>Create sync token</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => act("/settings", { paused: !p.paused })}>{p.paused ? "Resume" : "Emergency pause"}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => act("/settings", { lock_unit: !p.lock_unit })}>{p.lock_unit ? "Lock single functions" : "Lock whole units"}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => act("/reconcile", {}, (r) => setInfo(`Checked ${r.checked} pull requests, accepted ${r.accepted}.`))}>Check merged PRs</button>
      </div>
      {token && <><p className="muted">Shown once. Use as LTD_SYNC_TOKEN.</p><Copy text={token} /></>}
      {info && <p>{info}</p>}
      <form onSubmit={(e) => { const v = formData(e); act("/settings", { max_active_tasks: Number(v.max) }); }}>
        <label>Most functions reserved at once<input name="max" type="number" min="0" max="500" defaultValue={p.max_active_tasks} /></label>
        <button className="secondary" disabled={busy}>Save limit</button>
      </form>
      {(p.status === "draft" || p.status === "rejected") && (
        <p>3. <button type="button" disabled={busy || !p.last_revision} onClick={() => act("/submit", {}, (r) =>
          setInfo(r.eligibility.mature_enough && r.eligibility.recently_active ? "Submitted for review." : "Submitted. It is below the usual maturity or activity criteria, so it needs an exception."))}>Submit for approval</button></p>
      )}
      {message}
      <h2>Review queue</h2>
      <Submissions slug={p.slug} />
    </section>
  );
}

function Register({ meta, reload }: { meta?: Meta; reload: () => Promise<void> }) {
  const { busy, run, message } = useAction();
  const fields: [string, string, string][] = [
    ["repo", "GitHub repository (owner/name) you administer", "owner/project"],
    ["slug", "Short identifier", "my-project"],
    ["name", "Display name", ""],
    ["summary", "One-line summary", ""],
    ["target", "Target / game version", "us-1.0"],
    ["platform", "Platform", ""],
    ["arch", "CPU architecture", "mips"],
    ["compiler", "Compiler", ""],
  ];
  return (
    <form onSubmit={(e) => {
      const { accept, ...v } = formData(e);
      void run(async () => { await api("/api/maintain/projects", { ...v, accept_terms: accept }); await reload(); });
    }}>
      {fields.map(([name, label, hint]) => <label key={name}>{label}<input name={name} placeholder={hint} required /></label>)}
      <div className="panel"><strong>AI-assisted contribution policy</strong><p>{meta?.terms.text}</p>
        <label className="check"><input type="checkbox" name="accept" value={meta?.terms.version} required />I accept this policy, and I have the right to offer this project for contributions.</label>
      </div>
      <button disabled={busy || !meta}>Register project</button>
      {message}
    </form>
  );
}

export function Maintain({ me }: { me: { data?: Me } }) {
  const meta = useApi<Meta>("/api/meta");
  if (!me.data) return <><h1>Maintain</h1><SignIn meta={meta.data} /></>;
  return <Dashboard meta={meta.data} />;
}

function Dashboard({ meta }: { meta?: Meta }) {
  const mine = useApi<{ projects: Mine[] }>("/api/maintain/projects");
  return (
    <>
      <h1>Maintain</h1>
      <Load state={mine}>
        {(d) => <>{d.projects.map((p) => <Manage key={p.slug} p={p} reload={mine.reload} />)}</>}
      </Load>
      <h2>Register a project</h2>
      <p className="muted">LTD is AI-assisted only. Admission needs original, openly licensed or explicitly authorised material, confirmed by a reviewer.</p>
      <Register meta={meta} reload={mine.reload} />
    </>
  );
}
