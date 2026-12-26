import { api, useApi, type Me, type Meta, type Stats } from "../api";
import { formData, Load, percent, Table, useAction, User, when } from "../ui";

interface Row {
  slug: string; name: string; summary: string; status: string; legal_basis: string | null; repo_full_name: string; target: string;
  compiler: string; maintainer: string; stats: Stats | null; terms_accepted_at: number;
}

function Panel() {
  const projects = useApi<{ projects: Row[] }>("/api/admin/projects");
  const meta = useApi<Meta>("/api/meta");
  const audit = useApi<{ audit: { actor_id: number | null; action: string; subject: string; at: number }[] }>("/api/admin/audit");
  const { busy, run, message } = useAction();
  const review = (slug: string, body: object) =>
    void run(async () => { await api(`/api/admin/projects/${slug}`, body); await projects.reload(); await audit.reload(); });
  return (
    <>
      {message}
      <h2>Projects</h2>
      <Load state={projects}>
        {(d) => <>{d.projects.map((p) => (
          <section className="panel" key={p.slug}>
            <strong>{p.name}</strong> <span className="muted">· {p.status} · {p.legal_basis ?? "no legal basis"}</span>
            <div>{p.summary}</div>
            <div className="muted">
              <a href={`https://github.com/${p.repo_full_name}`} rel="noreferrer">{p.repo_full_name}</a> · {p.target} · {p.compiler} · <User login={p.maintainer} /> · terms accepted {when(p.terms_accepted_at)}
              {p.stats && ` · ${percent(p.stats.matched_bytes, p.stats.total_bytes)} matched of ${p.stats.total} functions`}
            </div>
            <form onSubmit={(e) => { const v = formData(e); review(p.slug, { decision: "approve", legal_basis: v.basis, note: v.note || undefined }); }}>
              <label>Legal basis
                <select name="basis" required defaultValue={p.legal_basis ?? ""}>
                  <option value="" disabled>Choose…</option><option value="original">Independently created</option>
                  <option value="open_licensed">Openly licensed</option><option value="authorized">Explicitly authorised by the rights holder</option>
                </select>
              </label>
              <label>Note to maintainer<input name="note" maxLength={280} /></label>
              <div className="row">
                <button disabled={busy}>Approve</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => review(p.slug, { decision: "reject" })}>Reject</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => review(p.slug, { decision: "suspend" })}>Suspend</button>
              </div>
            </form>
          </section>
        ))}</>}
      </Load>
      <h2>Intake: {meta.data?.intake}</h2>
      <div className="row">
        <button type="button" className="secondary" onClick={() => void run(async () => { await api("/api/admin/intake", { intake: "closed" }); location.reload(); })}>Stop assigning work</button>
        <button type="button" className="secondary" onClick={() => void run(async () => { await api("/api/admin/intake", { intake: "open" }); location.reload(); })}>Resume</button>
      </div>
      <h2>Suspend or restore a contributor</h2>
      <form onSubmit={(e) => { const v = formData(e); void run(async () => { await api(`/api/admin/users/${v.login}`, { suspended: v.action === "suspend" }); await audit.reload(); }); }}>
        <label>GitHub login<input name="login" required pattern="[A-Za-z0-9\-]{1,39}" /></label>
        <label>Action<select name="action"><option value="suspend">Suspend</option><option value="restore">Restore</option></select></label>
        <button disabled={busy}>Apply</button>
      </form>
      <h2>Audit log</h2>
      <Load state={audit}>
        {(d) => <Table head={["When", "Actor", "Action", "Subject"]} empty="Empty." rows={d.audit.map((a) => [when(a.at), a.actor_id ?? "–", a.action, a.subject])} />}
      </Load>
    </>
  );
}

export function Admin({ me }: { me: { data?: Me } }) {
  return (
    <>
      <h1>Moderation</h1>
      {me.data?.admin ? <Panel /> : <p className="muted">Administrators only.</p>}
    </>
  );
}
