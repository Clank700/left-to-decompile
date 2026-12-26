import { useState, type ReactNode } from "react";
import { api, useApi, type Me, type Meta, type State, type Stats } from "../api";
import { ArtFiles, bytes, Copy, formData, Load, num, percent, Repo, Status, Table, useAction, User, useTitle } from "../ui";
import { Field } from "../field";
import { SignIn } from "./contribute";

interface Mine {
  slug: string; name: string; status: string; review_note: string | null; paused: number; lock_unit: number; max_active_tasks: number;
  repo_full_name: string; target: string; last_revision: string | null; stats: Stats | null;
  marathon_ready: number; franchise: string | null; art_cover: string | null; art_banner: string | null;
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
        {(d) => <Table head={["State", "Contributor", "Size", "Level", "Pull request", ""]} empty="Nothing waiting for review."
          rows={d.submissions.map((s) => [<Status value={s.status} />, <User login={s.login} />, bytes(s.size), `T${s.tier}`,
            s.pr_number ? <a href={`https://github.com/${d.repository}/pull/${s.pr_number}`} rel="noreferrer">#{s.pr_number}</a> : "–",
            <span className="row">
              <button type="button" disabled={busy} onClick={() => decide(s.id, "accept")}>Attest and accept</button>
              <button type="button" className="quiet" disabled={busy} onClick={() => decide(s.id, "reject")}>Reject</button>
            </span>])} />}
      </Load>
    </>
  );
}

const STATUS: Record<string, string> = {
  draft: "Not submitted yet", pending: "Waiting for approval", approved: "Listed", rejected: "Not approved", suspended: "Suspended",
};

const Setup = ({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) => (
  <li className={done ? "done" : undefined}>
    <span className="n" aria-hidden="true">{done ? "✓" : n}</span>
    <div><h4>{title}{done && <span className="sr"> (done)</span>}</h4>{children}</div>
  </li>
);

/** Everything here lives in the repository, so the site needs no uploads. */
const Extras = ({ p }: { p: Mine }) => (
  <>
    <h3>Pictures and marathons</h3>
    <ul className="controls">
      <li>
        <div>
          <p><b>Cover: {p.art_cover ? `cover.${p.art_cover} found` : "none yet"}. Banner: {p.art_banner ? `banner.${p.art_banner} found` : "none yet"}.</b>
            Until you add some, your project gets a generated picture. There is no upload here: put the files in your repository and sync.</p>
          <ul className="needs">
            <li><code>.ltd/cover.png</code>, upright 3:4, about 600×800, under 300 KB</li>
            <li><code>.ltd/banner.png</code>, wide 3:1, about 1500×500, under 500 KB</li>
            <li>PNG, JPG (<code>.jpg</code>) or WebP, and only pictures you have the right to publish</li>
            <li>A site admin looks at new art before visitors see it, each time it changes</li>
          </ul>
          {p.last_revision && (p.art_cover || p.art_banner) && <ArtFiles repo={p.repo_full_name} revision={p.last_revision} cover={p.art_cover} banner={p.art_banner} />}
        </div>
      </li>
      <li>
        <div>
          <p><b>{p.marathon_ready ? "In the running for marathons" : "Not taking part in marathons"}</b>
            For 24 hours every AI on this site works on one game that people voted for. Opt in only if you can review that many pull requests. {p.marathon_ready ? "To leave, set this to false" : "To join, add this"} in <code>.ltd/manifest.toml</code> and sync.</p>
          <pre className="source"><code>[marathon]{"\n"}ready = {p.marathon_ready ? "false" : "true"}</code></pre>
        </div>
      </li>
      <li>
        <div>
          <p><b>{p.franchise ? `Series: ${p.franchise}` : "No series set"}</b>
            People can follow every game in a series. Set <code>franchise = "Series name"</code> under <code>[project]</code> in the same file.</p>
        </div>
      </li>
    </ul>
  </>
);

function Manage({ p, reload }: { p: Mine; reload: () => Promise<void> }) {
  const [token, setToken] = useState<string>();
  const [info, setInfo] = useState<string>();
  const { busy, run, message } = useAction();
  const act = (path: string, body: object, after?: (r: any) => void) =>
    void run(async () => { const r = await api(`/api/maintain/projects/${p.slug}${path}`, body); after?.(r); await reload(); });
  const synced = Boolean(p.last_revision);
  const submitted = p.status !== "draft" && p.status !== "rejected";

  const setup = (
    <ol className="setup">
      <Setup n={1} title="Add the integration" done={synced}>
        <p>Give this to your coding agent, then review the pull request it opens.</p>
        <Copy text={onboarding(p.slug, p.target)} />
      </Setup>
      <Setup n={2} title="Sync your progress" done={synced}>
        <p>The GitHub Actions workflow does this without a secret. To sync from anywhere else, create a token.</p>
        <button type="button" className="quiet" disabled={busy} onClick={() => act("/sync-token", { label: "maintainer" }, (r) => setToken(r.token))}>Create sync token</button>
        {token && <><p>Shown once. Set it as <code>LTD_SYNC_TOKEN</code>.</p><Copy text={token} /></>}
      </Setup>
      <Setup n={3} title="Submit for approval" done={submitted}>
        <p>{submitted ? STATUS[p.status] : synced ? "A reviewer confirms the legal basis before your project is listed." : "Available after the first sync."}</p>
        {!submitted && <button type="button" disabled={busy || !synced} onClick={() => act("/submit", {}, (r) =>
          setInfo(r.eligibility.mature_enough && r.eligibility.recently_active ? "Submitted for review." : "Submitted. It is below the usual maturity or activity criteria, so it needs an exception."))}>Submit for approval</button>}
      </Setup>
    </ol>
  );

  return (
    <section className="card managed" aria-labelledby={`m-${p.slug}`}>
      <div className="managed-head">
        <h2 id={`m-${p.slug}`}>{p.name}</h2>
        <p><strong>{STATUS[p.status] ?? p.status}{p.paused ? ", paused" : ""}</strong> <Repo name={p.repo_full_name} /> {p.target}</p>
        {p.stats && <p>{percent(p.stats.matched_bytes, p.stats.total_bytes)} matched across {num(p.stats.total)} functions</p>}
        <div className="strip"><Field total={p.stats?.total_bytes ?? 0} matched={p.stats?.matched_bytes ?? 0} pitch={9} label={p.stats ? `${percent(p.stats.matched_bytes, p.stats.total_bytes)} matched` : "Not synced yet"} /></div>
      </div>
      {p.review_note && <p className="notice">Reviewer note: {p.review_note}</p>}
      {message}
      {info && <p className="notice" role="status">{info}</p>}
      {!submitted && setup}

      <h3>Review queue</h3>
      <Submissions slug={p.slug} />
      <p><button type="button" className="quiet" disabled={busy} onClick={() => act("/reconcile", {}, (r) => setInfo(`Checked ${r.checked} pull requests, accepted ${r.accepted}.`))}>Check merged pull requests</button></p>

      <h3>Controls</h3>
      <ul className="controls">
        <li>
          <p><b>{p.paused ? "Paused" : "Handing out work"}</b>{p.paused ? "Nobody can claim new functions." : "Pause to stop new claims at once."}</p>
          <button type="button" className="quiet" disabled={busy} onClick={() => act("/settings", { paused: !p.paused })}>{p.paused ? "Resume" : "Emergency pause"}</button>
        </li>
        <li>
          <p><b>{p.lock_unit ? "Locking whole units" : "Locking single functions"}</b>{p.lock_unit ? "One contributor per source file at a time." : "Several contributors can work in one source file."}</p>
          <button type="button" className="quiet" disabled={busy} onClick={() => act("/settings", { lock_unit: !p.lock_unit })}>{p.lock_unit ? "Lock single functions" : "Lock whole units"}</button>
        </li>
        <li>
          <form onSubmit={(e) => { const v = formData(e); act("/settings", { max_active_tasks: Number(v.max) }); }}>
            <label>Most functions reserved at once<input name="max" type="number" min="0" max="500" required defaultValue={p.max_active_tasks} /></label>
            <button className="quiet" disabled={busy}>Save limit</button>
          </form>
        </li>
      </ul>
      <Extras p={p} />
      {submitted && <details><summary>Integration and sync token</summary>{setup}</details>}
    </section>
  );
}

function Register({ meta, reload }: { meta?: Meta; reload: () => Promise<void> }) {
  const { busy, run, message } = useAction();
  const fields: [string, string, string][] = [
    ["repo", "GitHub repository you administer", "owner/project"],
    ["name", "Project name", ""],
    ["slug", "Short ID for its address", "my-project"],
    ["summary", "One-line summary", ""],
    ["target", "Target or game version", "us-1.0"],
    ["arch", "CPU architecture", "mips"],
    ["compiler", "Compiler", ""],
  ];
  return (
    <form className="register" onSubmit={(e) => {
      const { accept, ...v } = formData(e);
      void run(async () => { await api("/api/maintain/projects", { ...v, accept_terms: accept }); await reload(); });
    }}>
      <div className="fields">{fields.map(([name, label, hint]) => <label key={name}>{label}<input name={name} placeholder={hint} required autoComplete="off" /></label>)}
        <label>Platform
          <select name="platform" required defaultValue="" disabled={!meta}>
            <option value="" disabled>Choose one</option>
            {Object.entries(meta?.platforms ?? {}).map(([group, names]) => <optgroup key={group} label={group}>{names.map((n) => <option key={n}>{n}</option>)}</optgroup>)}
          </select>
        </label>
      </div>
      <fieldset className="policy">
        <legend>AI-assisted contribution policy</legend>
        {meta ? <p>{meta.terms.text}</p> : <p className="muted">Loading the policy</p>}
        <label className="check"><input type="checkbox" name="accept" value={meta?.terms.version} required disabled={!meta} /><span>I accept this policy, and I have the right to offer this project for contributions.</span></label>
      </fieldset>
      {message}
      <button className="large" disabled={busy || !meta}>Register project</button>
    </form>
  );
}

export default function Maintain({ me }: { me: State<Me> }) {
  useTitle("Maintain");
  const meta = useApi<Meta>("/api/meta");
  return (
    <section className="page wide">
      <h1>Bring your project</h1>
      <p className="intro">Get small pull requests from people’s AI agents. You review and merge as usual, and you can pause at any time. We store sizes, hashes and match results, never your code.</p>
      {me.data ? <Dashboard meta={meta.data} /> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}
    </section>
  );
}

function Dashboard({ meta }: { meta?: Meta }) {
  const mine = useApi<{ projects: Mine[] }>("/api/maintain/projects");
  return (
    <Load state={mine}>
      {(d) => {
        const form = (
          <>
            <p>The project must be a public repository, and original, openly licensed or explicitly authorised. A reviewer confirms this before it is listed.</p>
            <Register key={d.projects.length} meta={meta} reload={mine.reload} />
          </>
        );
        return (
          <>
            {d.projects.map((p) => <Manage key={p.slug} p={p} reload={mine.reload} />)}
            {d.projects.length ? <details className="another"><summary>Register another project</summary>{form}</details> : <><h2>Register a project</h2>{form}</>}
          </>
        );
      }}
    </Load>
  );
}
