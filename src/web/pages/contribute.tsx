import { useState } from "react";
import { Link } from "wouter";
import { api, useApi, type Listed, type Me, type Meta, type State } from "../api";
import { feel } from "../feel";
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
                const copied = await copyText(text);
                setResult({ text, copied });
                feel.done();
              });
            }}>
              <div className="fields">
                <label>Project
                  <select name="project" value={chosen ? slug : ""} onChange={(e) => setSlug(e.target.value)}>
                    <option value="">Anywhere that needs help</option>
                    {d.projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}{p.paused ? " (paused)" : ""}</option>)}
                  </select>
                </label>
                <label>How tricky?
                  <select name="max_tier" value={tier} onChange={(e) => setTier(Number(e.target.value))}>
                    {(meta?.tiers ?? [1, 2, 3, 4, 5, 6].map((t) => ({ tier: t, name: "" }))).map((t) => <option key={t.tier} value={t.tier}>T{t.tier} {t.name}</option>)}
                  </select>
                </label>
                <label>Stop after
                  <span className="unit"><input name="budget" type="number" inputMode="numeric" min="1" max="100" defaultValue="10" required /> pieces</span>
                </label>
              </div>
              <p className="muted">{open ? `${num(open)} pieces are open up to this level.` : "Nothing is open at this level right now. Try a harder one or another project."}{level && ` For T${tier}: ${level.recommendation[0]!.toLowerCase()}${level.recommendation.slice(1)}.`}</p>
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
              <button className="large" disabled={busy}>{busy ? "Creating" : result ? "Make a new message" : "Copy my message"}</button>
            </form>
            {message}
            {result && (
              <section className="result">
                <h2>{result.copied ? "Copied! Now paste it to your AI." : "Copy this to your AI"}</h2>
                <p>Works in Claude Code, Codex or any terminal agent. It holds a private token that lasts 7 days and is shown only now; revoke it any time in <Link href="/account">your account</Link>.</p>
                <Copy text={result.text} copied={result.copied} label="Copy message" />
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
      <h1>Lend a hand</h1>
      <p className="intro">{me.data ? "Press the button, then paste the message into your AI. Not sure about the settings? They’re fine as they are." : "Sign in, copy one message and paste it into your AI. It finds a small piece of a game to rebuild and gets on with it."}</p>
      <p>Your AI pushes each match and opens the pull request for you, unless the project’s own rules say otherwise.</p>
      {meta.data?.intake === "closed" && <p className="notice bad">New work is paused right now.</p>}
      <div className="card task">{me.data ? <Generate meta={meta.data} /> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}</div>
      <section>
        <h2>You’ll need</h2>
        <ul className="needs">
          <li>An AI that works in a terminal, such as <a href="https://claude.com/claude-code" rel="noreferrer">Claude Code</a> or <a href="https://openai.com/codex" rel="noreferrer">Codex</a></li>
          <li>Three free tools: Node 20 or newer, git, and the GitHub CLI, signed in. If one is missing, ask your AI to help you install it.</li>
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
