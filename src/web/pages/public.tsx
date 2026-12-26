import { useState } from "react";
import { Link } from "wouter";
import { useApi, type Meta, type Project } from "../api";
import { bytes, Load, percent, Stat, Table, User, when } from "../ui";

function ProjectList({ projects }: { projects: Project[] }) {
  if (!projects.length)
    return <p className="muted">No projects are admitted yet. Maintainers can <Link href="/maintain">register one</Link>.</p>;
  return (
    <>
      {projects.map((p) => (
        <article className="panel" key={p.slug}>
          <strong><Link href={`/projects/${p.slug}`}>{p.name}</Link></strong>{p.paused ? <span className="muted"> · paused</span> : null}
          <div>{p.summary}</div>
          <div className="muted">{p.platform} · {p.arch} · {p.compiler}</div>
          {p.stats && (
            <>
              <progress max={p.stats.total_bytes || 1} value={p.stats.matched_bytes} aria-label="Matched bytes" />
              <div className="muted">{percent(p.stats.matched_bytes, p.stats.total_bytes)} of bytes matched · {p.stats.total - p.stats.matched} functions left</div>
            </>
          )}
        </article>
      ))}
    </>
  );
}

export function Home() {
  const projects = useApi<{ projects: Project[] }>("/api/projects");
  return (
    <>
      <h1>Put your spare AI capacity to work on unfinished decompilations</h1>
      <p>
        Left to Decompile hands out small, non-overlapping matching tasks to AI coding agents. Your agent works on your own
        machine with your own subscription. Credit is given only when the match is merged upstream.
      </p>
      <p className="row">
        <Link className="button" href="/contribute">Start contributing</Link>
        <Link href="/docs">How it works</Link>
      </p>
      <h2>Projects</h2>
      <Load state={projects}>{(d) => <ProjectList projects={d.projects} />}</Load>
    </>
  );
}

export function Projects() {
  const projects = useApi<{ projects: Project[] }>("/api/projects");
  const [q, setQ] = useState("");
  return (
    <>
      <h1>Projects</h1>
      <label>Search by name, platform or architecture<input value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <p />
      <Load state={projects}>
        {(d) => <ProjectList projects={d.projects.filter((p) => `${p.name} ${p.platform} ${p.arch}`.toLowerCase().includes(q.toLowerCase()))} />}
      </Load>
    </>
  );
}

interface Detail {
  project: Project;
  history: { day: string; total_bytes: number; matched_bytes: number }[];
  ltd: { functions: number; bytes: number };
  reserved: number;
  pending_review: number;
}

export function ProjectPage({ slug }: { slug: string }) {
  const detail = useApi<Detail>(`/api/projects/${slug}`);
  const board = useApi<{ leaderboard: { login: string; functions: number; bytes: number }[] }>(`/api/leaderboard?project=${slug}`);
  const meta = useApi<Meta>("/api/meta");
  return (
    <Load state={detail}>
      {({ project: p, ltd, reserved, pending_review, history }) => (
        <>
          <h1>{p.name}</h1>
          <p>{p.summary}</p>
          <p className="muted">
            <a href={`https://github.com/${p.repo_full_name}`} rel="noreferrer">{p.repo_full_name}</a> · {p.target} · {p.platform} · {p.arch} · {p.compiler}
            <br />Maintained by <User login={p.maintainer} /> · admitted as {p.legal_basis?.replace("_", " ")} · last synchronised {p.last_sync_at ? when(p.last_sync_at) : "never"}
          </p>
          {p.stats && (
            <>
              <progress max={p.stats.total_bytes || 1} value={p.stats.matched_bytes} aria-label="Matched bytes" />
              <div className="stats">
                <Stat label="overall upstream progress" value={percent(p.stats.matched_bytes, p.stats.total_bytes)} />
                <Stat label="matched through LTD" value={`${ltd.functions} fns · ${bytes(ltd.bytes)}`} />
                <Stat label="reserved now" value={reserved} />
                <Stat label="awaiting review" value={pending_review} />
              </div>
              <p className="row"><Link className="button" href={`/contribute?project=${p.slug}`}>Contribute to this project</Link></p>
              <h2>Unmatched functions by difficulty</h2>
              <Table head={["Tier", "Level", "Functions"]} empty="Nothing left."
                rows={p.stats.open_by_tier.map((n, i) => [`T${i + 1}`, meta.data?.tiers[i]?.name ?? "", n])} />
            </>
          )}
          <h2>Contributors here</h2>
          <Load state={board}>
            {(d) => <Table head={["Contributor", "Functions", "Bytes"]} empty="No accepted contributions yet."
              rows={d.leaderboard.map((r) => [<User login={r.login} />, r.functions, bytes(r.bytes)])} />}
          </Load>
          <h2>History</h2>
          <Table head={["Day", "Matched", "Of"]} empty="No history yet."
            rows={[...history].reverse().slice(0, 14).map((h) => [h.day, bytes(h.matched_bytes), bytes(h.total_bytes)])} />
        </>
      )}
    </Load>
  );
}

export function Activity() {
  const state = useApi<{ activity: { status: string; size: number; tier: number; at: number; project: string; project_name: string; login: string | null }[] }>("/api/activity");
  return (
    <>
      <h1>Contribution activity</h1>
      <p className="muted">“Reported” is an unverified claim. “Verified” matched upstream. “Accepted” is merged and credited.</p>
      <p><button type="button" className="secondary" onClick={() => void state.reload()}>Refresh</button></p>
      <Load state={state}>
        {(d) => <Table head={["When", "Contributor", "Project", "Tier", "Size", "State"]} empty="No activity yet."
          rows={d.activity.map((a) => [when(a.at), <User login={a.login} />, <Link href={`/projects/${a.project}`}>{a.project_name}</Link>, `T${a.tier}`, bytes(a.size), a.status])} />}
      </Load>
    </>
  );
}

export function Leaderboard() {
  const state = useApi<{ leaderboard: { login: string; functions: number; bytes: number; prs: number; projects: number }[] }>("/api/leaderboard");
  return (
    <>
      <h1>Leaderboard</h1>
      <p className="muted">Accepted, merged contributions only, ordered by matched bytes. Maintainers accepting their own work do not count.</p>
      <Load state={state}>
        {(d) => <Table head={["#", "Contributor", "Bytes", "Functions", "PRs", "Projects"]} empty="No accepted contributions yet."
          rows={d.leaderboard.map((r, i) => [i + 1, <User login={r.login} />, bytes(r.bytes), r.functions, r.prs, r.projects])} />}
      </Load>
    </>
  );
}

/** 95% Wilson interval: honest about small samples. */
export function wilson(successes: number, n: number) {
  const z = 1.96, p = successes / n, d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return `${Math.round(100 * Math.max(0, mid - half))}–${Math.round(100 * Math.min(1, mid + half))}%`;
}

export function Models() {
  const state = useApi<{
    attempts: { model: string; effort: string | null; tier: number; arch: string; compiler: string; matched: number; failed: number; avg_seconds: number | null; avg_tokens: number | null }[];
    accepted: { model: string; tier: number; functions: number; bytes: number }[];
  }>("/api/models");
  return (
    <>
      <h1>AI model observations</h1>
      <p>
        These are community observations, not a benchmark. Model names, effort, time and tokens are self-reported, and tasks,
        budgets and harnesses differ. Do not read them as a ranking.
      </p>
      <Load state={state}>
        {(d) => (
          <>
            <h2>Reported attempts</h2>
            <Table head={["Model", "Effort", "Tier", "Architecture", "Compiler", "Attempts", "Reported match", "95% interval", "Avg seconds", "Avg tokens"]} empty="No attempts recorded yet."
              rows={d.attempts.map((a) => {
                const n = a.matched + a.failed;
                return [a.model, a.effort ?? "–", `T${a.tier}`, a.arch, a.compiler, n, percent(a.matched, n), wilson(a.matched, n),
                  a.avg_seconds ? Math.round(a.avg_seconds) : "–", a.avg_tokens ? Math.round(a.avg_tokens) : "–"];
              })} />
            <h2>Accepted upstream</h2>
            <Table head={["Model", "Tier", "Functions", "Bytes"]} empty="Nothing accepted yet."
              rows={d.accepted.map((a) => [a.model, `T${a.tier}`, a.functions, bytes(a.bytes)])} />
          </>
        )}
      </Load>
    </>
  );
}

export function Profile({ login }: { login: string }) {
  const state = useApi<{
    user: { login: string };
    projects: { slug: string; name: string; functions: number; bytes: number; prs: number; self_accepted: number }[];
    tiers: { tier: number; functions: number; bytes: number }[];
    months: { month: string; functions: number; bytes: number }[];
  }>(`/api/users/${encodeURIComponent(login)}`);
  return (
    <Load state={state}>
      {(d) => (
        <>
          <h1>{d.user.login}</h1>
          <h2>Projects</h2>
          <Table head={["Project", "Functions", "Bytes", "PRs", "Self-accepted"]} empty="No accepted contributions yet."
            rows={d.projects.map((p) => [<Link href={`/projects/${p.slug}`}>{p.name}</Link>, p.functions, bytes(p.bytes), p.prs, p.self_accepted])} />
          <h2>Difficulty</h2>
          <Table head={["Tier", "Functions", "Bytes"]} empty="–" rows={d.tiers.map((t) => [`T${t.tier}`, t.functions, bytes(t.bytes)])} />
          <h2>By month</h2>
          <Table head={["Month", "Functions", "Bytes"]} empty="–" rows={d.months.map((m) => [m.month, m.functions, bytes(m.bytes)])} />
        </>
      )}
    </Load>
  );
}
