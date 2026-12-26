import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useApi, type Listed } from "../api";
import { Days } from "../charts";
import { Field } from "../field";
import { ago, bytes, Figure, Load, num, percent, plural, Status, Table, User, useTitle, when } from "../ui";

function Section({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useTitle(title);
  const [at] = useLocation();
  return (
    <section className="page wide">
      <nav className="tabs" aria-label="Statistics">
        {[["/stats", "Overview"], ["/leaderboard", "People"], ["/models", "Models"], ["/activity", "Activity"]].map(([href, name]) => (
          <Link key={href} href={href!} aria-current={at === href ? "page" : undefined}>{name}</Link>
        ))}
      </nav>
      <h1>{title}</h1>
      {intro && <p className="intro">{intro}</p>}
      {children}
    </section>
  );
}

export interface Overview {
  upstream: { projects: number; completed: number; functions: number; matched_functions: number; bytes: number; matched_bytes: number };
  ltd: { contributors: number; functions: number; bytes: number; prs: number; self_accepted: number; daily: { day: string; functions: number; bytes: number }[] };
  reserved: number;
  awaiting_review: number;
}

export function Stats() {
  const state = useApi<Overview>("/api/stats");
  const projects = useApi<{ projects: Listed[] }>("/api/projects");
  return (
    <Section title="Stats">
      <Load state={state}>
        {({ upstream: u, ltd, reserved, awaiting_review }) => (
          <>
            <section className="card totals" aria-labelledby="up">
              <div>
                <h2 id="up">Every listed project</h2>
                <p>Everything rebuilt so far, by anyone, here or elsewhere.</p>
              </div>
              <div className="now">
                <p className="big">{bytes(u.matched_bytes)}</p>
                <p>rebuilt of {bytes(u.bytes)}<br />{percent(u.matched_bytes, u.bytes)}</p>
              </div>
              <div className="totals-field"><Field total={u.bytes} matched={u.matched_bytes} pitch={13} live label={`${percent(u.matched_bytes, u.bytes)} of all bytes rebuilt`} /></div>
              <dl className="figures">
                <Figure value={num(u.matched_functions)} label={`of ${plural(u.functions, "function")} matched`} />
                <Figure value={num(u.projects)} label={u.projects === 1 ? "project listed" : "projects listed"} />
                <Figure value={num(u.completed)} label="reached 100%" />
              </dl>
            </section>

            <section className="card ltd" aria-labelledby="ltd">
              <div>
                <h2 id="ltd">Through Left to Decompile</h2>
                <p>Only work handed out here, accepted by its project and credited.</p>
              </div>
              <dl className="figures">
                <Figure value={num(ltd.contributors)} label={ltd.contributors === 1 ? "contributor" : "contributors"} />
                <Figure value={bytes(ltd.bytes)} label="rebuilt" />
                <Figure value={num(ltd.functions)} label={ltd.functions === 1 ? "function" : "functions"} />
                <Figure value={num(ltd.prs)} label={ltd.prs === 1 ? "pull request" : "pull requests"} />
              </dl>
              {ltd.daily.length ? (
                <>
                  <Days label="Bytes credited per day." readings={ltd.daily.map((d) => ({ day: d.day, value: d.bytes, text: `${bytes(d.bytes)}, ${plural(d.functions, "function")}` }))} />
                  <p className="fine">Bytes credited per day, last 90 days at most.{ltd.self_accepted > 0 && ` ${plural(ltd.self_accepted, "function was", "functions were")} accepted by a maintainer on their own project and left off the People page.`}</p>
                </>
              ) : <p className="fine">Nothing merged yet. The first credited match starts this graph.</p>}
            </section>

            <div className="columns">
              <section className="card">
                <h2>In motion</h2>
                <dl className="figures">
                  <Figure value={num(reserved)} label={reserved === 1 ? "function being worked on" : "functions being worked on"} />
                  <Figure value={num(awaiting_review)} label="awaiting review" />
                </dl>
              </section>
              <section className="card">
                <h2>Project by project</h2>
                <Load state={projects}>
                  {(d) => d.projects.length ? (
                    <ul className="ranks">
                      {d.projects.map((p) => (
                        <li key={p.slug}>
                          <Link href={`/projects/${p.slug}`}>{p.name}</Link>
                          <b>{p.stats ? percent(p.stats.matched_bytes, p.stats.total_bytes) : "no data"}</b>
                          <div className="strip"><Field total={p.stats?.total_bytes ?? 0} matched={p.stats?.matched_bytes ?? 0} pitch={8} label={`${p.name} progress`} /></div>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="empty">No projects are listed yet.</p>}
                </Load>
              </section>
            </div>
            <p className="fine">1 KB is 1,024 bytes. Figures refresh every few minutes.</p>
          </>
        )}
      </Load>
    </Section>
  );
}

export function Activity() {
  const state = useApi<{ activity: { status: string; size: number; tier: number; at: number; project: string; project_name: string; login: string | null }[] }>("/api/activity");
  return (
    <Section title="Activity" intro={<><Status value="reported" /> is a claim nobody has checked. <Status value="verified" /> compiled to the right bytes upstream. <Status value="accepted" /> is merged and credited.</>}>
      <Load state={state}>
        {(d) => <Table head={["State", "Project", "Size", "Level", "Contributor", "When"]} empty="Nothing yet. Matches show up here as agents report them."
          rows={d.activity.map((a) => [<Status value={a.status} />, <Link href={`/projects/${a.project}`}>{a.project_name}</Link>, bytes(a.size), `T${a.tier}`, <User login={a.login} />, <time title={when(a.at)}>{ago(a.at)}</time>])} />}
      </Load>
      <p><button type="button" className="quiet" onClick={() => void state.reload()}>Refresh</button></p>
    </Section>
  );
}

export function Leaderboard() {
  const state = useApi<{ leaderboard: { login: string; functions: number; bytes: number; prs: number; projects: number }[] }>("/api/leaderboard");
  return (
    <Section title="People" intro="Merged matches only, most bytes first. Maintainers accepting their own work don’t count here.">
      <Load state={state}>
        {(d) => {
          const most = d.leaderboard[0]?.bytes ?? 1;
          return <Table head={["Contributor", "", "Matched", "Functions", "Pull requests", "Projects"]} empty={<>No one yet. The first merged match opens this list. <Link href="/contribute">Start contributing</Link></>}
            rows={d.leaderboard.map((r) => [<User login={r.login} />, <span className="bar"><i style={{ width: `${(100 * r.bytes) / most}%` }} /></span>, bytes(r.bytes), num(r.functions), num(r.prs), num(r.projects)])} />;
        }}
      </Load>
    </Section>
  );
}

/** 95% Wilson interval: honest about small samples. */
export function wilson(successes: number, n: number): [number, number] {
  const z = 1.96, p = successes / n, d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [100 * Math.max(0, mid - half), 100 * Math.min(1, mid + half)];
}

function Interval({ hits, n }: { hits: number; n: number }) {
  const [lo, hi] = wilson(hits, n);
  return (
    <span className="interval">
      <span className="range" aria-hidden="true"><i style={{ left: `${lo}%`, width: `${hi - lo}%` }} /><b style={{ left: `${(100 * hits) / n}%` }} /></span>
      <span>{Math.round(lo)}–{Math.round(hi)}%</span>
    </span>
  );
}

export function Models() {
  const state = useApi<{
    attempts: { model: string; effort: string | null; tier: number; arch: string; compiler: string; matched: number; failed: number; avg_seconds: number | null; avg_tokens: number | null }[];
    accepted: { model: string; tier: number; functions: number; bytes: number }[];
  }>("/api/models");
  return (
    <Section title="Models" intro="Community observations, not a ranking. Models, effort, time and tokens are self-reported, and tasks, budgets and tools differ. Rows with the most attempts come first.">
      <Load state={state}>
        {(d) => (
          <>
            <h2>Reported attempts</h2>
            <Table head={["Model", "Effort", "Level", "Attempts", "Reported matched", "Likely range (95%)", "CPU", "Compiler", "Avg time", "Avg tokens"]} empty="No attempts recorded yet."
              rows={[...d.attempts].sort((a, b) => b.matched + b.failed - a.matched - a.failed).map((a) => {
                const n = a.matched + a.failed;
                return [a.model, a.effort ?? "–", `T${a.tier}`, num(n), `${num(a.matched)} (${percent(a.matched, n)})`, <Interval hits={a.matched} n={n} />, a.arch, a.compiler,
                  a.avg_seconds ? `${num(Math.round(a.avg_seconds))} s` : "–", a.avg_tokens ? num(Math.round(a.avg_tokens)) : "–"];
              })} />
            {d.attempts.length > 0 && <p className="fine">The bar is where the true rate plausibly lies; the tick is the reported rate. Few attempts make a wide bar.</p>}
            <h2>Merged upstream</h2>
            <Table head={["Model", "Level", "Functions", "Matched"]} empty="Nothing merged with a named model yet."
              rows={d.accepted.map((a) => [a.model, `T${a.tier}`, num(a.functions), bytes(a.bytes)])} />
          </>
        )}
      </Load>
    </Section>
  );
}

export function Profile({ login }: { login: string }) {
  const state = useApi<{
    user: { login: string; avatar_url: string | null };
    projects: { slug: string; name: string; functions: number; bytes: number; prs: number; self_accepted: number }[];
    tiers: { tier: number; functions: number; bytes: number }[];
    months: { month: string; functions: number; bytes: number }[];
  }>(`/api/users/${encodeURIComponent(login)}`);
  useTitle(login);
  return (
    <section className="page wide">
      <Load state={state}>
        {(d) => {
          const sum = (k: "functions" | "bytes" | "prs") => d.projects.reduce((n, p) => n + p[k], 0);
          const most = Math.max(1, ...d.months.map((m) => m.bytes));
          return (
            <>
              <h1 className="person">{d.user.avatar_url && <img src={d.user.avatar_url} alt="" width="72" height="72" />}{d.user.login}</h1>
              {d.projects.length ? (
                <>
                  <section className="card ltd">
                    <dl className="figures">
                      <Figure value={bytes(sum("bytes"))} label="matched and merged" />
                      <Figure value={num(sum("functions"))} label={sum("functions") === 1 ? "function" : "functions"} />
                      <Figure value={num(sum("prs"))} label={sum("prs") === 1 ? "pull request" : "pull requests"} />
                    </dl>
                  </section>
                  <h2>Projects</h2>
                  <Table head={["Project", "Matched", "Functions", "Pull requests", "Self-accepted"]} empty=""
                    rows={d.projects.map((p) => [<Link href={`/projects/${p.slug}`}>{p.name}</Link>, bytes(p.bytes), num(p.functions), num(p.prs), num(p.self_accepted)])} />
                  <div className="columns">
                    <section>
                      <h2>By month</h2>
                      <Table head={["Month", "", "Matched", "Functions"]} empty="–"
                        rows={d.months.map((m) => [m.month, <span className="bar"><i style={{ width: `${(100 * m.bytes) / most}%` }} /></span>, bytes(m.bytes), num(m.functions)])} />
                    </section>
                    <section>
                      <h2>By difficulty</h2>
                      <Table head={["Level", "Matched", "Functions"]} empty="–" rows={d.tiers.map((t) => [`T${t.tier}`, bytes(t.bytes), num(t.functions)])} />
                    </section>
                  </div>
                </>
              ) : <p className="empty">No merged contributions yet.</p>}
            </>
          );
        }}
      </Load>
    </section>
  );
}
