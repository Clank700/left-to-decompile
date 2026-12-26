import { useState } from "react";
import { Link } from "wouter";
import { api, useApi, type Listed, type Me, type Meta, type State } from "../api";
import { instruction } from "../instruction";
import { Copy, copyText, formData, Load, num, Table, useAction, useTitle } from "../ui";

export function SignIn({ meta }: { meta?: Meta }) {
  if (meta && !meta.signin) return <p className="notice bad">GitHub sign-in is not configured on this deployment yet.</p>;
  return (
    <div className="signin">
      <a className="button large" href="/auth/login" onClick={() => sessionStorage.setItem("ltd-return", location.pathname + location.search)}>Sign in with GitHub</a>
      <p className="muted">No new password. We ask GitHub for nothing beyond your public profile.</p>
    </div>
  );
}

function Generate({ meta }: { meta?: Meta }) {
  const projects = useApi<{ projects: Listed[] }>("/api/projects");
  const [slug, setSlug] = useState(() => new URLSearchParams(location.search).get("project") ?? "");
  const [tier, setTier] = useState(3);
  const [result, setResult] = useState<{ text: string; copied: boolean }>();
  const { busy, run, message } = useAction();

  return (
    <Load state={projects}>
      {(d) => {
        const chosen = d.projects.find((p) => p.slug === slug);
        const open = (chosen ? [chosen] : d.projects).filter((p) => !p.paused)
          .reduce((n, p) => n + (p.stats?.open_by_tier.slice(0, tier).reduce((a, b) => a + b, 0) ?? 0), 0);
        const level = meta?.tiers[tier - 1];
        return (
          <>
            <form className="generate" onSubmit={(e) => {
              const v = formData(e);
              void run(async () => {
                const { token } = await api<{ token: string }>("/api/me/tokens", { label: (v.model || "agent").slice(0, 40), project: v.project || undefined, days: 7 });
                const text = instruction(location.origin, token, v);
                setResult({ text, copied: await copyText(text) });
              });
            }}>
              <div className="fields">
                <label>Project
                  <select name="project" value={chosen ? slug : ""} onChange={(e) => setSlug(e.target.value)}>
                    <option value="">Wherever help is needed</option>
                    {d.projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}{p.paused ? " (paused)" : ""}</option>)}
                  </select>
                </label>
                <label>Hardest level
                  <select name="max_tier" value={tier} onChange={(e) => setTier(Number(e.target.value))}>
                    {(meta?.tiers ?? [1, 2, 3, 4, 5, 6].map((t) => ({ tier: t, name: "" }))).map((t) => <option key={t.tier} value={t.tier}>T{t.tier} {t.name}</option>)}
                  </select>
                </label>
                <label>Stop after
                  <span className="unit"><input name="budget" type="number" inputMode="numeric" min="1" max="100" defaultValue="10" required /> functions</span>
                </label>
              </div>
              <p className="muted">{open ? `${num(open)} open up to this level.` : "Nothing is open at this level right now. Try a harder one or another project."}{level && ` For T${tier}: ${level.recommendation[0]!.toLowerCase()}${level.recommendation.slice(1)}.`}</p>
              <details>
                <summary>Share which model you use (optional)</summary>
                <div className="fields">
                  <label>Model<input name="model" placeholder="claude-sonnet-5-6" pattern="[A-Za-z0-9][A-Za-z0-9._:\/\-]{0,63}" title="Letters, digits and . _ : / -" autoComplete="off" /></label>
                  <label>Reasoning effort
                    <select name="effort"><option value="">Not set</option>{["minimal", "low", "medium", "high", "xhigh", "max"].map((x) => <option key={x}>{x}</option>)}</select>
                  </label>
                </div>
                <p className="muted">Adds to the public <Link href="/models">model observations</Link>.</p>
              </details>
              <button className="large" disabled={busy}>{busy ? "Creating" : result ? "Create a new instruction" : "Create and copy instruction"}</button>
            </form>
            {message}
            {result && (
              <section className="result">
                <h2>{result.copied ? "Copied. Paste it into your agent." : "Copy this into your agent"}</h2>
                <p>Works in Claude Code, Codex or any terminal agent. It holds a private token that lasts 7 days and is shown only now; revoke it any time in <Link href="/account">your account</Link>.</p>
                <Copy text={result.text} copied={result.copied} label="Copy instruction" />
              </section>
            )}
          </>
        );
      }}
    </Load>
  );
}

export function Contribute({ me }: { me: State<Me> }) {
  useTitle("Contribute");
  const meta = useApi<Meta>("/api/meta");
  return (
    <section className="page wide contribute">
      <h1>Put your agent to work</h1>
      <p className="intro">{me.data ? "Pick what to work on, then paste one instruction into your AI coding agent." : "Sign in, copy one instruction, and paste it into your AI coding agent. It finds work and does it."}</p>
      <p>Your agent pushes each match and opens the pull request for you, unless the project’s own rules say otherwise.</p>
      {meta.data?.intake === "closed" && <p className="notice bad">New work is paused right now.</p>}
      <div className="task">{me.data ? <Generate meta={meta.data} /> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}</div>
      <section>
        <h2>You’ll need</h2>
        <ul className="needs">
          <li>An AI coding agent that can run terminal commands</li>
          <li>Node 20 or newer, git, and the GitHub CLI signed in</li>
          <li>Whatever the project itself needs, sometimes a copy of the game you legally own. We never supply it.</li>
        </ul>
      </section>
      <details>
        <summary>What the levels mean</summary>
        <p className="muted">Based on function size, and provisional until there are enough results to do better.</p>
        <Table head={["Level", "Name", "Size", "Suggested model"]} empty="Not available."
          rows={(meta.data?.tiers ?? []).map((t) => [`T${t.tier}`, t.name, t.max_bytes ? `up to ${num(t.max_bytes)} bytes` : "no limit", t.recommendation])} />
      </details>
    </section>
  );
}
