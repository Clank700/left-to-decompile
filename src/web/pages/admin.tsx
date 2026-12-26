import { api, useApi, type Me, type Meta, type State, type Stats } from "../api";
import { formData, Load, num, percent, Repo, Table, useAction, User, useTitle, when } from "../ui";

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
            <details className="review" key={p.slug} open={p.status === "pending"}>
              <summary>{p.name} <span className="muted">{p.status}, {p.legal_basis?.replace("_", " ") ?? "no legal basis"}</span></summary>
              <p>{p.summary}</p>
              <dl className="facts">
                <dt>Repository</dt><dd><Repo name={p.repo_full_name} /></dd>
                <dt>Target</dt><dd>{p.target}, {p.compiler}</dd>
                <dt>Maintainer</dt><dd><User login={p.maintainer} /></dd>
                <dt>Terms accepted</dt><dd>{when(p.terms_accepted_at)}</dd>
                <dt>Progress</dt><dd>{p.stats ? `${percent(p.stats.matched_bytes, p.stats.total_bytes)} matched of ${num(p.stats.total)} functions` : "not synced"}</dd>
              </dl>
              <form onSubmit={(e) => { const v = formData(e); review(p.slug, { decision: "approve", legal_basis: v.basis, note: v.note || undefined }); }}>
                <div className="fields">
                  <label>Legal basis
                    <select name="basis" required defaultValue={p.legal_basis ?? ""}>
                      <option value="" disabled>Choose…</option><option value="original">Independently created</option>
                      <option value="open_licensed">Openly licensed</option><option value="authorized">Explicitly authorised by the rights holder</option>
                    </select>
                  </label>
                  <label>Note to maintainer<input name="note" maxLength={280} /></label>
                </div>
                <div className="row">
                  <button disabled={busy}>Approve</button>
                  {(["reject", "suspend"] as const).map((decision) => (
                    <button key={decision} type="button" className="quiet" disabled={busy} onClick={(e) => {
                      const note = String(new FormData(e.currentTarget.form!).get("note") ?? "");
                      review(p.slug, { decision, note: note || undefined });
                    }}>{decision === "reject" ? "Reject" : "Suspend"}</button>
                  ))}
                </div>
              </form>
            </details>
          ))}</> : <p className="empty">No projects registered.</p>}
        </Load>
      </section>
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
