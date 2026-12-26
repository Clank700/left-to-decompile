import { useState } from "react";
import { api, useApi, type Me, type Meta, type State, type Stats } from "../api";
import { ArtFiles, BASIS, formData, Load, num, percent, Repo, Table, useAction, User, useTitle, when } from "../ui";

interface Row {
  removed_at: number | null;
  slug: string; name: string; summary: string; status: string; legal_basis: string | null; repo_full_name: string; target: string;
  compiler: string; maintainer: string; stats: Stats | null; terms_accepted_at: number; last_revision: string | null;
  marathon_ready: number; art_cover: string | null; art_banner: string | null; art_json: string | null;
}

/** What visitors see today, to compare with the files above. */
function Shown({ p }: { p: Row }) {
  const art = p.art_json ? JSON.parse(p.art_json) as { revision: string; cover: string | null; banner: string | null } : null;
  if (!art || (!art.cover && !art.banner)) return <p className="muted">No art is public yet.</p>;
  if (art.revision === p.last_revision) return <p className="muted">This art is public.</p>;
  return <details><summary>Art that is public now</summary><ArtFiles repo={p.repo_full_name} revision={art.revision} cover={art.cover} banner={art.banner} /></details>;
}

interface Event { id: number; starts_at: number; ends_at: number; vote_closes_at: number; cancelled: number; winner: string | null; votes: number }

function Marathons() {
  const state = useApi<{ marathons: Event[] }>("/api/admin/marathons");
  const { busy, run, message } = useAction();
  const [asking, ask] = useState<number>();
  const seconds = (local: string) => Math.floor(new Date(local).getTime() / 1000);
  return (
    <section>
      <h2>Marathons</h2>
      {message}
      <form onSubmit={(e) => { const v = formData(e), form = e.currentTarget; void run(async () => { await api("/api/admin/marathons", { starts_at: seconds(v.starts!), vote_closes_at: seconds(v.closes!) }); form.reset(); await state.reload(); }); }}>
        <div className="fields">
          <label>Starts, then runs 24 hours<input type="datetime-local" name="starts" required /></label>
          <label>Voting ends<input type="datetime-local" name="closes" required /></label>
        </div>
        <p className="muted">Times are in your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Voting opens at once.</p>
        <button disabled={busy}>Plan marathon</button>
      </form>
      <Load state={state}>
        {(d) => <Table head={["Starts", "Voting ends", "Votes", "Game", "State", ""]} empty="None planned."
          rows={d.marathons.map((m) => {
            const over = m.ends_at * 1000 < Date.now();
            return [when(m.starts_at), when(m.vote_closes_at), num(m.votes), m.winner ?? "–", m.cancelled ? "Cancelled" : over ? "Over" : "Planned or running",
              m.cancelled || over ? "" : asking === m.id
                ? <span className="row"><button type="button" className="danger" disabled={busy} onClick={() => void run(async () => { await api(`/api/admin/marathons/${m.id}/cancel`, {}); ask(undefined); await state.reload(); })}>Cancel it for good</button><button type="button" className="quiet" onClick={() => ask(undefined)}>Keep</button></span>
                : <button type="button" className="quiet" onClick={() => ask(m.id)}>Cancel</button>];
          })} />}
      </Load>
    </section>
  );
}

function Panel() {
  const projects = useApi<{ projects: Row[] }>("/api/admin/projects");
  const meta = useApi<Meta>("/api/meta");
  const audit = useApi<{ audit: { actor_id: number | null; action: string; subject: string; at: number }[] }>("/api/admin/audit");
  const { busy, run, message } = useAction();
  const review = (slug: string, body: object) =>
    void run(async () => {
      // A refusal can mean the project synced since; show the new state either way.
      try { await api(`/api/admin/projects/${slug}`, body); } finally { await projects.reload(); await audit.reload(); }
    });
  const intake = (value: string) => void run(async () => { await api("/api/admin/intake", { intake: value }); location.reload(); });
  return (
    <>
      {message}
      <section>
        <h2>New work: {meta.data ? (meta.data.intake === "open" ? "being assigned" : "stopped") : "…"}</h2>
        <div className="row">
          <button type="button" className="danger" disabled={busy} onClick={() => intake("closed")}>Stop assigning work</button>
          <button type="button" className="quiet" disabled={busy} onClick={() => intake("open")}>Resume</button>
        </div>
      </section>
      <section>
        <h2>Projects</h2>
        <Load state={projects}>
          {(d) => d.projects.length ? <>{d.projects.map((p) => (
            <div className="review" key={p.slug}>
            {p.status !== "suspended" && <button type="button" className="danger" disabled={busy} onClick={() => review(p.slug, { decision: "suspend" })} aria-label={`Delist ${p.name} now`}>Delist now</button>}
            <details open={p.status === "pending"}>
              <summary>{p.name} <span className="muted">{p.removed_at ? "removed by its maintainer" : p.status === "suspended" ? "delisted" : p.status}, {BASIS[p.legal_basis ?? ""]?.toLowerCase() ?? "no basis yet"}</span></summary>
              <p>{p.summary}</p>
              <dl className="facts">
                <dt>Repository</dt><dd><Repo name={p.repo_full_name} /></dd>
                <dt>Target</dt><dd>{p.target}, {p.compiler}</dd>
                <dt>Maintainer</dt><dd><User login={p.maintainer} /></dd>
                <dt>Terms accepted</dt><dd>{when(p.terms_accepted_at)}</dd>
                <dt>Progress</dt><dd>{p.stats ? `${percent(p.stats.matched_bytes, p.stats.total_bytes)} matched of ${num(p.stats.total)} functions` : "not synced"}</dd>
                <dt>Marathons</dt><dd>{p.marathon_ready ? "opted in" : "not opted in"}</dd>
                <dt>Revision</dt><dd><code>{p.last_revision?.slice(0, 10) ?? "–"}</code></dd>
              </dl>
              {(p.art_cover || p.art_banner) && p.last_revision && (
                <>
                  <h3>Art at this revision</h3>
                  <ArtFiles repo={p.repo_full_name} revision={p.last_revision} cover={p.art_cover} banner={p.art_banner} />
                </>
              )}
              <Shown p={p} />
              <form onSubmit={(e) => { const v = formData(e); review(p.slug, { decision: "approve", revision: p.last_revision ?? undefined, legal_basis: v.basis, note: v.note || undefined }); }}>
                <div className="fields">
                  <label>Listed as (the maintainer’s answer is preselected)
                    <select name="basis" required defaultValue={p.legal_basis ?? ""}>
                      <option value="" disabled>Choose one</option>{Object.entries(BASIS).map(([value, name]) => <option key={value} value={value}>{name}{value === "community" ? " (no permission, coordination only)" : ""}</option>)}
                    </select>
                  </label>
                  <label>Note to maintainer<input name="note" maxLength={280} /></label>
                </div>
                <div className="row">
                  <button disabled={busy || Boolean(p.removed_at)}>{p.status === "approved" ? "Approve again" : p.status === "suspended" ? "List again" : "Approve"}</button>
                  {p.status !== "suspended" && <button type="button" className="quiet" disabled={busy} onClick={(e) => {
                    const note = String(new FormData(e.currentTarget.form!).get("note") ?? "");
                    review(p.slug, { decision: "reject", note: note || undefined });
                  }}>Reject</button>}
                </div>
              </form>
            </details>
            </div>
          ))}</> : <p className="empty">No projects registered.</p>}
        </Load>
      </section>
      <Marathons />
      <section>
        <h2>Suspend or restore a contributor</h2>
        <form onSubmit={(e) => { const v = formData(e); void run(async () => { await api(`/api/admin/users/${v.login}`, { suspended: v.action === "suspend" }); await audit.reload(); }); }}>
          <div className="fields">
            <label>GitHub login<input name="login" required pattern="[A-Za-z0-9\-]{1,39}" /></label>
            <label>Action<select name="action"><option value="suspend">Suspend</option><option value="restore">Restore</option></select></label>
          </div>
          <button disabled={busy}>Apply</button>
        </form>
      </section>
      <section>
        <h2>Audit log</h2>
        <Load state={audit}>
          {(d) => <Table head={["When", "Actor", "Action", "Subject"]} empty="Empty." rows={d.audit.map((a) => [when(a.at), a.actor_id ?? "–", a.action, a.subject])} />}
        </Load>
      </section>
    </>
  );
}

export default function Admin({ me }: { me: State<Me> }) {
  useTitle("Moderation");
  return (
    <section className="page wide">
      <h1>Moderation</h1>
      {me.data?.admin ? <Panel /> : me.data || me.error ? <p className="empty">Administrators only.</p> : <Load state={{}}>{() => null}</Load>}
    </section>
  );
}
