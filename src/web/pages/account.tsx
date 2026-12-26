import { useState } from "react";
import { Link } from "wouter";
import { api, useApi, type Listed, type Me, type Meta } from "../api";
import { Days } from "../charts";
import { FollowButton, useSession } from "../session";
import { asWindow, bytes, Figure, Load, num, plural, Segmented, Status, Table, useAction, useQuery, useTitle, when, WINDOWS } from "../ui";
import { SignIn } from "./contribute";

function Tokens() {
  const tokens = useApi<{ tokens: { id: number; kind: string; label: string; expires_at: number; project: string | null }[] }>("/api/me/tokens");
  const { busy, run, message } = useAction();
  return (
    <section>
      <h2>Live tokens</h2>
      {message}
      <Load state={tokens}>
        {(d) => <Table head={["Label", "Use", "Project", "Expires", ""]} empty="None. Copying a message to your AI makes one."
          rows={d.tokens.map((t) => [t.label, t.kind === "sync" ? "project sync" : "agent", t.project ?? "any", when(t.expires_at),
            <button type="button" className="quiet" disabled={busy} aria-label={`Revoke ${t.label}`} onClick={() => void run(async () => { await api(`/api/me/tokens/${t.id}`, undefined, "DELETE"); await tokens.reload(); })}>Revoke</button>])} />}
      </Load>
    </section>
  );
}

interface Mine { id: number; project_id: number; fid: string; status: string; pr_number: number | null; size: number; breakthrough: number; created_at: number; accepted_at: number | null }
interface Totals { functions: number; bytes: number; projects: number; prs: number; breakthroughs: number }
interface Personal {
  totals: Totals; pending: { functions: number; bytes: number };
  recent: { project: string; project_name: string; size: number; status: string; breakthrough: number; at: number }[];
  marathons: { id: number; starts_at: number; project: string; project_name: string; functions: number }[];
}
/** The export stops here, so anything derived from it is only complete below this. */
const EXPORT_LIMIT = 5000;

const sum = (list: Mine[]): Totals => ({
  functions: list.length, bytes: list.reduce((n, s) => n + s.size, 0), projects: new Set(list.map((s) => s.project_id)).size,
  prs: new Set(list.filter((s) => s.pr_number).map((s) => `${s.project_id}#${s.pr_number}`)).size, breakthroughs: list.filter((s) => s.breakthrough).length,
});

const STEPS: [keyof Totals, number[], (n: number) => string][] = [
  ["bytes", [1024, 10240, 102400, 1 << 20, 10 << 20], (n) => `${bytes(n).replace(".00", "").replace(".0", "")} rebuilt`],
  ["functions", [1, 10, 50, 100, 500, 1000], (n) => (n === 1 ? "First piece merged" : `${num(n)} pieces merged`)],
  ["projects", [2, 5, 10, 25], (n) => `${n} games helped`],
  ["breakthroughs", [1, 5, 25], (n) => (n === 1 ? "First breakthrough" : `${n} breakthroughs`)],
];

function Milestones({ totals, accepted }: { totals: Totals; accepted?: Mine[] }) {
  // Walk through the history once and note the day each step was passed.
  const dates = new Map<string, number>(), so: Totals = { functions: 0, bytes: 0, projects: 0, prs: 0, breakthroughs: 0 }, games = new Set<number>();
  for (const s of [...(accepted ?? [])].sort((a, b) => a.accepted_at! - b.accepted_at!)) {
    so.functions++; so.bytes += s.size; so.projects = games.add(s.project_id).size; so.breakthroughs += s.breakthrough;
    for (const [key, steps] of STEPS) for (const n of steps) if (so[key] >= n && !dates.has(key + n)) dates.set(key + n, s.accepted_at!);
  }
  const reached = STEPS.flatMap(([key, steps, name]) => steps.filter((n) => totals[key] >= n).map((n) => ({ name: name(n), at: dates.get(key + n) })));
  const next = STEPS.flatMap(([key, steps, name]) => {
    const n = steps.find((x) => x > totals[key]);
    return n && (key !== "breakthroughs" || totals[key]) ? [{ key, name: name(n), share: totals[key] / n }] : [];
  });
  return (
    <section className="card">
      <h2>Milestones</h2>
      <ul className="next">{next.map((m) => <li key={m.key}><span>{m.name}</span><span className="bar" role="img" aria-label={`${Math.floor(100 * m.share)}% there`}><i style={{ width: `${100 * m.share}%` }} /></span></li>)}</ul>
      {reached.length > 0 && <ul className="reached">{reached.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((m) => <li key={m.name}><b>{m.name}</b>{m.at && <small>{new Date(m.at * 1000).toLocaleDateString(undefined, { dateStyle: "medium" })}</small>}</li>)}</ul>}
    </section>
  );
}

function Progress() {
  const [query, set] = useQuery(), window = asWindow(query.get("window"));
  const stats = useApi<Personal>("/api/me/stats");
  // The export holds every submission with its date, so one request serves all time spans.
  const all = useApi<{ submissions: Mine[] }>("/api/me/export");
  const accepted = all.data?.submissions.filter((s) => s.status === "accepted" && s.accepted_at);
  const seconds = { "24h": 86400, "7d": 604800, "30d": 2592000, "90d": 7776000, all: Infinity }[window];
  return (
    <Load state={stats}>
      {({ totals, pending, recent, marathons }) => {
        const now = Date.now() / 1000, inside = accepted?.filter((s) => now - s.accepted_at! <= seconds);
        const t = window === "all" ? totals : inside && sum(inside);
        const days = new Map<string, number>();
        for (const s of inside ?? []) { const day = new Date(s.accepted_at! * 1000).toISOString().slice(0, 10); days.set(day, (days.get(day) ?? 0) + s.size); }
        return (
          <>
            <section className="card ltd" aria-label="Your matches">
              <Segmented label="Time span" options={WINDOWS} value={window} onChange={(w) => set("window", w === "all" ? null : w)} />
              {t ? (
                <dl className="figures">
                  <Figure value={bytes(t.bytes)} label="rebuilt by you" />
                  <Figure value={num(t.functions)} label={t.functions === 1 ? "piece merged" : "pieces merged"} />
                  <Figure value={num(t.projects)} label={t.projects === 1 ? "game helped" : "games helped"} />
                  <Figure value={num(t.prs)} label={t.prs === 1 ? "pull request" : "pull requests"} />
                  <Figure value={num(t.breakthroughs)} label={t.breakthroughs === 1 ? "breakthrough" : "breakthroughs"} />
                </dl>
              ) : <Load state={all}>{() => null}</Load>}
              {pending.functions > 0 && <p>{plural(pending.functions, "more piece")} ({bytes(pending.bytes)}) waiting for review.</p>}
              {days.size > 0 && window !== "24h" ? <Days key={window} label="Bytes merged per day." readings={[...days].sort().map(([day, n]) => ({ day, value: n, text: bytes(n) }))} />
                : !totals.functions && <p>Your first merged match starts the count. <Link href="/contribute">Lend a hand</Link></p>}
            </section>
            <div className="columns">
              <Milestones totals={totals} accepted={all.data && all.data.submissions.length < EXPORT_LIMIT ? accepted : undefined} />
              <Following />
            </div>
            <section>
              <h2>Latest work</h2>
              <Table head={["State", "Game", "Size", "When"]} empty="Nothing submitted yet."
                rows={recent.map((r) => [<><Status value={r.status} />{r.breakthrough ? " (breakthrough)" : ""}</>, <Link href={`/projects/${r.project}`}>{r.project_name}</Link>, bytes(r.size), when(r.at)])} />
            </section>
            {marathons.length > 0 && (
              <section>
                <h2>Marathons you joined</h2>
                <Table head={["Date", "Game", "Pieces merged"]} empty="" rows={marathons.map((m) => [when(m.starts_at), <Link href={`/projects/${m.project}`}>{m.project_name}</Link>, num(m.functions)])} />
              </section>
            )}
          </>
        );
      }}
    </Load>
  );
}

function Following() {
  const { me } = useSession();
  const projects = useApi<{ projects: Listed[] }>("/api/projects").data?.projects ?? [];
  // Keep a row after unfollowing, so a slip is one press to undo.
  const [rows] = useState(me.data!.follows);
  const list = [...rows, ...me.data!.follows.filter((f) => !rows.some((r) => r.kind === f.kind && r.value === f.value))];
  return (
    <section className="card">
      <h2>Following</h2>
      {list.length ? (
        <ul className="follows">
          {list.map((f) => {
            const name = f.kind === "project" ? projects.find((p) => p.slug === f.value)?.name ?? f.value : f.value;
            return (
              <li key={f.kind + f.value}>
                <span><Link href={f.kind === "project" ? `/projects/${f.value}` : `/projects?${f.kind}=${encodeURIComponent(f.value)}`}>{name}</Link><small>{{ project: "Game", console: "Console", franchise: "Series" }[f.kind]}</small></span>
                <FollowButton kind={f.kind} value={f.value} name={name} icon />
              </li>
            );
          })}
        </ul>
      ) : <p className="empty">Press the heart on a game, console or series in <Link href="/projects">Projects</Link>. Your AI can then stick to those.</p>}
    </section>
  );
}

function Privacy() {
  const status = useApi<Me>("/api/me");
  const [sure, setSure] = useState(false);
  const { busy, run, message } = useAction();
  const visible = status.data?.public_profile;
  return (
    <section>
      <h2>Privacy</h2>
      <Load state={status}>
        {() => <p>{visible ? "Your GitHub name appears on public pages next to your work." : "You are hidden. Your work counts, without your name."}</p>}
      </Load>
      {message}
      <div className="row">
        <button type="button" className="quiet" disabled={busy || !status.data} onClick={() => void run(async () => { await api("/api/me/profile", { public_profile: !visible }); await status.reload(); })}>
          {visible === false ? "Show my name" : "Hide my name"}
        </button>
        <a className="button quiet" href="/api/me/export" download="ltd-export.json">Export my data</a>
        <button type="button" className="quiet" disabled={busy} onClick={() => void run(async () => { await api("/auth/logout", {}); location.assign("/"); })}>Sign out</button>
      </div>
      <h3>Delete account</h3>
      {sure ? (
        <div role="alertdialog" aria-label="Delete account">
          <p>This removes your identity and tokens, and suspends any project you maintain. It cannot be undone.</p>
          <div className="row">
            <button type="button" className="danger" disabled={busy} onClick={() => void run(async () => { await api("/api/me", {}, "DELETE"); location.assign("/"); })}>Delete for good</button>
            <button type="button" className="quiet" autoFocus onClick={() => setSure(false)}>Keep my account</button>
          </div>
        </div>
      ) : <button type="button" className="quiet" onClick={() => setSure(true)}>Delete my account</button>}
    </section>
  );
}

export default function Account() {
  const { me } = useSession();
  useTitle(me.data ? "Your page" : "Sign in");
  const meta = useApi<Meta>("/api/meta");
  return (
    <section className="page wide">
      <h1 className="person">{me.data?.avatar_url && <img src={me.data.avatar_url} alt="" width="56" height="56" />}{me.data?.login ?? "Your page"}</h1>
      {me.data ? <><Progress /><Tokens /><Privacy /></> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}
    </section>
  );
}
