import { useState } from "react";
import { api, useApi, type Me, type Meta, type State } from "../api";
import { bytes, Load, Status, Table, useAction, useTitle, when } from "../ui";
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

function Submissions() {
  // The export doubles as the history view, so there is no second endpoint to keep in step.
  const state = useApi<{ submissions: { id: number; fid: string; status: string; pr_number: number | null; size: number; created_at: number }[] }>("/api/me/export");
  return (
    <section>
      <h2>Your submissions</h2>
      <Load state={state}>
        {(d) => (
          <>
            <Table head={["State", "Function", "Size", "Pull request", "When"]} empty="Nothing submitted yet."
              rows={d.submissions.slice(0, 25).map((s) => [<Status value={s.status} />, <code>{s.fid.slice(0, 10)}</code>, bytes(s.size), s.pr_number ? `#${s.pr_number}` : "–", when(s.created_at)])} />
            {d.submissions.length > 25 && <p className="fine">Showing the latest 25. The export has them all.</p>}
          </>
        )}
      </Load>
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

export function Account({ me }: { me: State<Me> }) {
  useTitle("Account");
  const meta = useApi<Meta>("/api/meta");
  return (
    <section className="page">
      <h1>{me.data?.login ?? "Your account"}</h1>
      {me.data ? <><Submissions /><Tokens /><Privacy /></> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}
    </section>
  );
}
