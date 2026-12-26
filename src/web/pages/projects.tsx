import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { peek, useApi, type Listed, type Meta, type Point, type Project } from "../api";
import { Days, Progress, shortDay, type Reading } from "../charts";
import { Field } from "../field";
import { ago, bytes, Figure, Load, num, percent, plural, Repo, Table, User, useTitle, when } from "../ui";

const levels = (history: Point[]): Reading[] =>
  history.map((h) => ({
    day: h.day,
    value: h.total_bytes ? (100 * h.matched_bytes) / h.total_bytes : 0,
    text: `${percent(h.matched_bytes, h.total_bytes)}, ${bytes(h.matched_bytes)} of ${bytes(h.total_bytes)}`,
  }));

const share = (p: Project) => (p.stats?.total_bytes ? p.stats.matched_bytes / p.stats.total_bytes : 0);

/** One project: its name, how far along it is, the graph, and its bytes as squares. */
export function Card({ project: p, history, full = false, children }: { project: Project; history: Point[]; full?: boolean; children?: ReactNode }) {
  const s = p.stats, known = s && s.total_bytes > 0;
  const Title = full ? "h1" : "h3";
  const left = s ? s.total - s.matched : 0;
  const summary = known ? `${percent(s.matched_bytes, s.total_bytes)} of ${p.name} is rebuilt.` : "";
  return (
    <article className={full ? "card project-card full" : "card project-card"} style={{ viewTransitionName: `card-${p.slug}` }}>
      <div className="about">
        <p className="meta">{p.platform} · {p.arch}{p.paused ? <strong>Paused</strong> : null}</p>
        <Title>{full ? p.name : <Link href={`/projects/${p.slug}`}>{p.name}</Link>}</Title>
        <p>{p.summary}</p>
      </div>
      {known ? (
        <>
          <div className="now">
            <p className="big">{percent(s.matched_bytes, s.total_bytes)}</p>
            <p>{bytes(s.matched_bytes)} of {bytes(s.total_bytes)} rebuilt<br />{left ? `${plural(left, "piece")} left` : "Nothing left to decompile"}</p>
          </div>
          <div className="graph">
            {history.length ? <Progress readings={levels(history)} large={full} label={`Share rebuilt since ${shortDay(Date.parse(history[0]!.day) / 86_400_000)}. ${summary}`} />
              : <p className="empty">The graph starts with the next sync.</p>}
          </div>
          <div className="strip"><Field total={s.total_bytes} matched={s.matched_bytes} pitch={full ? 11 : 9} label={summary} /></div>
        </>
      ) : <p className="now empty">Waiting for its first sync.</p>}
      <div className="go">
        {children ?? (
          <>
            {left > 0 && !p.paused && <Link className="button quiet" href={`/contribute?project=${p.slug}`} aria-label={`Contribute to ${p.name}`}>Contribute</Link>}
            <Link className="more" href={`/projects/${p.slug}`} aria-label={`Details of ${p.name}`}>Details</Link>
          </>
        )}
      </div>
    </article>
  );
}

export function Cards({ projects, empty }: { projects: Listed[]; empty?: ReactNode }) {
  if (!projects.length) return <p className="empty">{empty ?? <>No projects are listed yet. If you maintain one, <Link href="/maintain">add it</Link>.</>}</p>;
  return <div className={projects.length === 1 ? "cards one" : "cards"}>{projects.map((p) => <Card key={p.slug} project={p} history={p.history} />)}</div>;
}

const SORTS: Record<string, [string, (a: Listed, b: Listed) => number]> = {
  name: ["Name", (a, b) => a.name.localeCompare(b.name)],
  left: ["Most left", (a, b) => remaining(b) - remaining(a)],
  near: ["Closest to done", (a, b) => share(b) - share(a)],
};
const remaining = (p: Project) => (p.stats ? p.stats.total_bytes - p.stats.matched_bytes : 0);

export function Projects() {
  useTitle("Projects");
  const state = useApi<{ projects: Listed[] }>("/api/projects");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("name");
  const many = (state.data?.projects.length ?? 0) > 1;
  return (
    <section className="page wide">
      <div className="page-head">
        <h1>Projects</h1>
        {many && (
          <div className="filters">
            <label>Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, platform, CPU" /></label>
            <label>Sort by<select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select></label>
          </div>
        )}
      </div>
      <Load state={state}>
        {(d) => (
          <Cards projects={d.projects.filter((p) => `${p.name} ${p.platform} ${p.arch} ${p.compiler}`.toLowerCase().includes(q.trim().toLowerCase())).sort(SORTS[sort]![1])}
            empty={q ? <>Nothing matches “{q}”.</> : undefined} />
        )}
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

  const gains = (detail.data?.history ?? []).slice(1).map((h, i) => {
    const d = h.matched_bytes - detail.data!.history[i]!.matched_bytes;
    return { day: h.day, value: d, text: `${d > 0 ? "+" : ""}${bytes(d)}` };
  });
  return (
    <section className="page wide project">
      <Card project={p} history={history} full>
        {p.paused ? <p>Paused. No new work is handed out right now.</p> : <Link className="button" href={`/contribute?project=${p.slug}`}>Contribute to this project</Link>}
        <Repo name={p.repo_full_name} />
      </Card>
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
                  {(b) => <Table head={["Name", "Matched", "Functions"]} empty="Nobody yet. The first merged match appears here."
                    rows={b.leaderboard.map((r) => [<User login={r.login} />, bytes(r.bytes), num(r.functions)])} />}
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
                  <dt>Listed as</dt><dd>{{ original: "original work", open_licensed: "openly licensed", authorized: "authorised by the rights holder" }[p.legal_basis ?? ""] ?? "–"}</dd>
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
    </section>
  );
}
