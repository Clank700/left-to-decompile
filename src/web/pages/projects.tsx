import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { peek, useApi, type Listed, type Meta, type Point, type Project } from "../api";
import { Days, Progress, shortDay, type Reading } from "../charts";
import { Art } from "../art";
import { Field } from "../field";
import { FollowButton, isFollowed, useSession } from "../session";
import { ago, BASIS, bytes, Contributors, CopyMail, Figure, Load, Mail, num, OnX, percent, plural, removal, Repo, Table, tally, useQuery, User, useTitle, when } from "../ui";

const levels = (history: Point[]): Reading[] =>
  history.map((h) => ({
    day: h.day,
    value: h.total_bytes ? (100 * h.matched_bytes) / h.total_bytes : 0,
    text: `${percent(h.matched_bytes, h.total_bytes)}, ${bytes(h.matched_bytes)} of ${bytes(h.total_bytes)}`,
  }));

const share = (p: Project) => (p.stats?.total_bytes ? p.stats.matched_bytes / p.stats.total_bytes : 0);

const remaining = (p: Project) => (p.stats ? p.stats.total_bytes - p.stats.matched_bytes : 0);
const graphLabel = (p: Project, history: Point[], summary: string) => `Share rebuilt since ${shortDay(Date.parse(history[0]!.day) / 86_400_000)}. ${summary}`;

/** One project in a list: picture, how far along, the graph. The whole card opens it. */
export function Card({ project: p }: { project: Listed }) {
  const s = p.stats, known = s && s.total_bytes > 0, left = s ? s.total - s.matched : 0;
  const summary = known ? `${percent(s.matched_bytes, s.total_bytes)} of ${p.name} is rebuilt.` : "";
  return (
    <article className="card project-card" style={{ viewTransitionName: `card-${p.slug}` }}>
      <Art project={p} />
      <div className="about">
        <p className="meta">{p.platform}{p.paused ? <strong>Paused</strong> : null}</p>
        <h3><Link href={`/projects/${p.slug}`}>{p.name}</Link></h3>
        <p className="roomy-only summary">{p.summary}</p>
        {known && <p className="now"><b className="big">{percent(s.matched_bytes, s.total_bytes)}</b><span><span className="roomy-only">{bytes(s.matched_bytes)} of {bytes(s.total_bytes)} rebuilt</span>{left ? `${plural(left, "piece")} left` : "All done"}</span></p>}
      </div>
      <FollowButton kind="project" value={p.slug} name={p.name} icon />
      <div className="graph">
        {!known ? <p className="empty">Waiting for its first sync.</p> : p.history.length ? <Progress small readings={levels(p.history)} label={graphLabel(p, p.history, summary)} />
          : <p className="empty">The graph starts with the next sync.</p>}
      </div>
      {left > 0 && !p.paused && <Link className="button quiet" href={`/contribute?project=${p.slug}`} aria-label={`Help with ${p.name}`}>Help</Link>}
    </article>
  );
}

export function Cards({ projects, empty }: { projects: Listed[]; empty?: ReactNode }) {
  if (!projects.length) return <p className="empty">{empty ?? <>No projects are listed yet. If you maintain one, <Link href="/maintain">add it</Link>.</>}</p>;
  return <div className="cards">{projects.map((p) => <Card key={p.slug} project={p} />)}</div>;
}

const SORTS: Record<string, [string, (a: Listed, b: Listed) => number]> = {
  name: ["Name", (a, b) => a.name.localeCompare(b.name)],
  near: ["Closest to done", (a, b) => share(b) - share(a)],
  left: ["Most left", (a, b) => remaining(b) - remaining(a)],
  recent: ["Latest progress", (a, b) => (b.last_sync_at ?? 0) - (a.last_sync_at ?? 0)],
};

export function Projects() {
  useTitle("Projects");
  const state = useApi<{ projects: Listed[] }>("/api/projects");
  const { me } = useSession();
  const [query, set] = useQuery();
  const q = query.get("q") ?? "", console = query.get("console"), franchise = query.get("franchise"), show = query.get("show");
  const sort = SORTS[query.get("sort") ?? ""] ? query.get("sort")! : "name";
  const chip = (key: string, value: string, name: ReactNode) => {
    const on = query.get(key) === value;
    return <button key={key + value} type="button" className="chip" aria-pressed={on} onClick={() => set(key, on ? null : value)}>{name}</button>;
  };
  return (
    <section className="page wide">
      <h1>Projects</h1>
      <Load state={state}>
        {(d) => {
          const words = q.toLowerCase().split(/\s+/).filter(Boolean);
          const shown = d.projects.filter((p) => words.every((w) => `${p.name} ${p.platform} ${p.arch} ${p.compiler} ${p.franchise ?? ""} ${p.maintainer}`.toLowerCase().includes(w))
            && (!console || p.platform === console) && (!franchise || p.franchise === franchise)
            && (show !== "open" || (!p.paused && remaining(p) > 0)) && (show !== "followed" || isFollowed(me.data, p))).sort(SORTS[sort]![1]);
          const consoles = tally(d.projects.map((p) => p.platform)), series = tally(d.projects.map((p) => p.franchise));
          return (
            <>
              {d.projects.length > 1 && (
                <div className="filters">
                  <input type="search" aria-label="Search projects" value={q} onChange={(e) => set("q", e.target.value)} placeholder="Search games, consoles, series" />
                  <select aria-label="Sort by" value={sort} onChange={(e) => set("sort", e.target.value === "name" ? null : e.target.value)}>{Object.entries(SORTS).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select>
                  <div className="chips" role="group" aria-label="Show only">
                    {chip("show", "open", "Needs help")}
                    {me.data && chip("show", "followed", "Followed")}
                    {consoles.length > 1 && consoles.map((c) => chip("console", c.name, <>{c.name} <small>{c.count}</small></>))}
                    {series.map((f) => chip("franchise", f.name, <>{f.name} <small>{f.count}</small></>))}
                  </div>
                </div>
              )}
              {(console || franchise) && (
                <p className="row">
                  {console && <FollowButton kind="console" value={console} name={`all ${console} games`} text={`Follow all ${console} games`} />}
                  {franchise && <FollowButton kind="franchise" value={franchise} name={`all ${franchise} games`} text={`Follow all ${franchise} games`} />}
                </p>
              )}
              <p className="sr" role="status">{plural(shown.length, "project")}</p>
              <Cards projects={shown} empty={d.projects.length ? <>Nothing fits. <button type="button" className="link" onClick={() => ["q", "console", "franchise", "show"].forEach((k) => set(k, null))}>Clear the filters</button></> : undefined} />
            </>
          );
        }}
      </Load>
      <p className="aside">Maintain a decompilation? <Link href="/maintain">Add your project</Link></p>
    </section>
  );
}

interface Detail {
  project: Project;
  history: (Point & { total_count: number; matched_count: number })[];
  ltd: { functions: number; bytes: number };
  reserved: number;
  pending_review: number;
}

export function Tiers({ open, meta }: { open: number[]; meta?: Meta }) {
  const most = Math.max(...open);
  if (!most) return <p className="empty">No open functions.</p>;
  return (
    <ol className="tiers">
      {open.map((n, i) => {
        const t = meta?.tiers[i];
        return (
          <li key={i}>
            <span>{t?.name ?? `Level ${i + 1}`}<small>T{i + 1}{t ? `, ${t.max_bytes ? `up to ${num(t.max_bytes)} bytes` : "any size"}` : ""}</small></span>
            <span className="bar"><i style={{ width: `${(100 * n) / most}%` }} /></span>
            <b>{num(n)}</b>
          </li>
        );
      })}
    </ol>
  );
}

export function ProjectPage({ slug }: { slug: string }) {
  const detail = useApi<Detail>(`/api/projects/${slug}`);
  const board = useApi<{ leaderboard: { login: string; functions: number; bytes: number }[] }>(`/api/leaderboard?project=${slug}`);
  const meta = useApi<Meta>("/api/meta");
  // Arriving from a list, the card is already known, so it can paint (and morph) at once.
  const listed = peek<{ projects: Listed[] }>("/api/projects")?.projects.find((p) => p.slug === slug);
  const p = detail.data?.project ?? listed;
  const history = detail.data?.history ?? listed?.history ?? [];
  useTitle(p?.name);
  if (!p || detail.error) return <section className="page"><Load state={detail}>{() => null}</Load></section>;

  const s = p.stats, known = s && s.total_bytes > 0;
  const summary = known ? `${percent(s.matched_bytes, s.total_bytes)} of ${p.name} is rebuilt.` : "";
  const gains = (detail.data?.history ?? []).slice(1).map((h, i) => {
    const d = h.matched_bytes - detail.data!.history[i]!.matched_bytes;
    return { day: h.day, value: d, text: `${d > 0 ? "+" : ""}${bytes(d)}` };
  });
  return (
    <section className="page wide project">
      <article className="card full" style={{ viewTransitionName: `card-${p.slug}` }}>
        <Art project={p} kind="banner" eager />
        <div className="title">
          <Art project={p} eager />
          <div className="about">
            <p className="meta">{p.platform} · {p.arch}{p.paused ? <strong>Paused</strong> : null}</p>
            <h1>{p.name}</h1>
            <p>{p.summary}</p>
          </div>
          <div className="row">
            {p.paused ? <p>Paused. No new work is handed out right now.</p> : <Link className="button" href={`/contribute?project=${p.slug}`}>Help with this game</Link>}
            <FollowButton kind="project" value={p.slug} name={p.name} />
            {p.platform !== "Other" && <FollowButton kind="console" value={p.platform} name={`all ${p.platform} games`} text={`All ${p.platform}`} />}
            {p.franchise && <FollowButton kind="franchise" value={p.franchise} name={`all ${p.franchise} games`} text={`All ${p.franchise}`} />}
            <Repo name={p.repo_full_name} />
          </div>
        </div>
        {known ? (
          <div className="state">
            <div className="now">
              <p className="big">{percent(s.matched_bytes, s.total_bytes)}</p>
              <p>{bytes(s.matched_bytes)} of {bytes(s.total_bytes)} rebuilt<br />{s.total > s.matched ? `${plural(s.total - s.matched, "piece")} left` : "Nothing left to decompile"}</p>
            </div>
            <div className="graph">
              {history.length ? <Progress readings={levels(history)} large label={graphLabel(p, history, summary)} /> : <p className="empty">The graph starts with the next sync.</p>}
            </div>
            <div className="strip"><Field total={s.total_bytes} matched={s.matched_bytes} pitch={11} label={summary} /></div>
          </div>
        ) : <p className="empty">Waiting for its first sync.</p>}
      </article>
      <Load state={detail}>
        {(d) => (
          <>
            <section className="card ltd" aria-labelledby="ltd">
              <h2 id="ltd">Through Left to Decompile</h2>
              <dl className="figures">
                <Figure value={bytes(d.ltd.bytes)} label="merged and credited" />
                <Figure value={num(d.ltd.functions)} label={d.ltd.functions === 1 ? "function" : "functions"} />
                <Figure value={num(d.reserved)} label="being worked on now" />
                <Figure value={num(d.pending_review)} label="awaiting review" />
              </dl>
            </section>
            <div className="columns">
              <section className="card">
                <h2>What’s left, by difficulty</h2>
                {p.stats ? <Tiers open={p.stats.open_by_tier} meta={meta.data} /> : <p className="empty">Not known until the first sync.</p>}
              </section>
              <section className="card">
                <h2>Contributors</h2>
                <Load state={board}>
                  {(b) => <Contributors people={b.leaderboard} empty="Nobody yet. The first merged match appears here." />}
                </Load>
              </section>
            </div>
            {gains.some((g) => g.value !== 0) && (
              <section>
                <h2>Change at each sync</h2>
                <div className="card"><Days readings={gains} label="Bytes gained or lost at each sync." /></div>
              </section>
            )}
            <div className="columns">
              <section>
                <h2>Build details</h2>
                <dl className="facts">
                  <dt>Target</dt><dd>{p.target}</dd>
                  <dt>Platform</dt><dd>{p.platform}, {p.arch}</dd>
                  <dt>Compiler</dt><dd>{p.compiler}</dd>
                  <dt>Maintainer</dt><dd><User login={p.maintainer} /></dd>
                  <dt>Listed as</dt><dd>{BASIS[p.legal_basis ?? ""] ?? "–"}{p.legal_basis === "community" && <small className="muted basis">Volunteers rebuild this game without the rights holder’s permission. This site only coordinates the work and hosts none of its code and no game files.</small>}</dd>
                  <dt>Last sync</dt><dd>{p.last_sync_at ? <time title={when(p.last_sync_at)}>{ago(p.last_sync_at)}</time> : "never"}</dd>
                </dl>
              </section>
              <section>
                <h2>Readings</h2>
                <Table head={["Day", "Matched", "Of", "Functions"]} empty="No readings yet."
                  rows={[...d.history].reverse().slice(0, 14).map((h) => [h.day, bytes(h.matched_bytes), bytes(h.total_bytes), `${num(h.matched_count)} of ${num(h.total_count)}`])} />
              </section>
            </div>
          </>
        )}
      </Load>
      <section className="card removal" aria-labelledby="removal">
        <h2 id="removal">Should this game not be here?</h2>
        <p>Tell us and we take it down. You don’t need an account or a reason, and we act on every request.</p>
        <div className="row"><a className="button quiet" href={removal(p.name, p.slug)}>Ask us to remove this game</a><Mail subject={`Please remove ${p.name} from Left to Decompile`} /><CopyMail /><OnX /></div>
        <p className="muted">Do you maintain it? <Link href="/maintain">Remove it yourself</Link>, at once.</p>
      </section>
    </section>
  );
}
