import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "wouter";
import { api, useApi, type Listed, type Me, type Meta, type State } from "../api";
import { Art } from "../art";
import { feel } from "../feel";
import { instruction } from "../instruction";
import { useRun } from "../run";
import { isFollowed, useSession } from "../session";
import { copyText, GitHubMark, Load, marathonPhase, num, percent, plural, Readable, signInHere, Table, useAction, useTitle, when } from "../ui";

const RunPanel = lazy(() => import("../run-panel"));
interface Message { text: string; token: string; copied: boolean }

export function SignIn({ meta }: { meta?: Meta }) {
  if (meta && !meta.signin) return <p className="notice bad">GitHub sign-in is not configured on this deployment yet.</p>;
  return (
    <div className="signin">
      <a className="button large" href="/auth/login" onClick={(e) => { e.preventDefault(); signInHere(); }}><GitHubMark />Sign in with GitHub</a>
      <p className="muted">No new password. We ask GitHub for nothing beyond your public profile.</p>
    </div>
  );
}

type Scope = "any" | "followed" | "pick";
interface Saved { scope: Scope; picked: string[]; tiers: number[]; stop: number | null }
const KEY = "ltd-help", MOST = 20, STOPS = [25, 100, 500];
const saved = (): Partial<Saved> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>; } catch { return {}; } };
const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function Pick({ projects, picked, set }: { projects: Listed[]; picked: string[]; set: (p: string[]) => void }) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  // Chosen games first when the list opens; the order then stays still while clicking.
  const order = useMemo(() => [...projects].sort((a, b) => Number(picked.includes(b.slug)) - Number(picked.includes(a.slug)) || a.name.localeCompare(b.name)), [projects]);
  const shown = order.filter((p) => words.every((w) => `${p.name} ${p.platform} ${p.franchise ?? ""}`.toLowerCase().includes(w)));
  return (
    <div className="picker">
      {projects.length > 6 && <input type="search" aria-label="Find a game" placeholder="Find a game" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul>
        {shown.map((p) => {
          const on = picked.includes(p.slug), done = p.stats && p.stats.matched === p.stats.total;
          return (
            <li key={p.slug}>
              <label className={on ? "pick on" : "pick"}>
                <input type="checkbox" checked={on} disabled={!on && (picked.length >= MOST || Boolean(p.paused || done))} onChange={() => { feel.press(); set(flip(picked, p.slug)); }} />
                <Art project={p} />
                <span><b>{p.name}</b><small>{p.platform}, {p.paused ? "paused" : done ? "finished" : p.stats ? percent(p.stats.matched_bytes, p.stats.total_bytes) : "not synced"}</small></span>
              </label>
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className="empty">Nothing matches “{q}”.</p>}
      {picked.length >= MOST && <p className="muted">That’s the most you can pick at once.</p>}
    </div>
  );
}

function Generate({ meta, me, done }: { meta?: Meta; me: Me; done: (m: Message) => void }) {
  const projects = useApi<{ projects: Listed[] }>("/api/projects");
  const { pulse } = useSession(), { start } = useRun();
  const [{ scope, picked, tiers, stop }, setAll] = useState<Saved>(() => {
    const asked = new URLSearchParams(location.search).get("project"), old = saved();
    return { scope: asked ? "pick" : old.scope ?? "any", picked: asked ? [asked] : old.picked ?? [], tiers: old.tiers ?? [], stop: old.stop === undefined ? 100 : old.stop };
  });
  const { busy, run, message } = useAction();
  const change = (part: Partial<Saved>) => setAll((now) => ({ ...now, ...part }));
  const m = pulse?.marathon, marathon = m && marathonPhase(m) === "live" && m.winner ? m : undefined;

  return (
    <Load state={projects}>
      {(d) => {
        const chosen = picked.filter((s) => d.projects.some((p) => p.slug === s));
        const mine = d.projects.filter((p) => isFollowed(me, p));
        const pool = (scope === "any" ? d.projects : scope === "followed" ? mine : d.projects.filter((p) => chosen.includes(p.slug))).filter((p) => !p.paused);
        const open = [0, 1, 2, 3, 4, 5].map((i) => pool.reduce((n, p) => n + (p.stats?.open_by_tier[i] ?? 0), 0));
        const total = open.reduce((n, x, i) => n + (!tiers.length || tiers.includes(i + 1) ? x : 0), 0);
        const missing = scope === "pick" && !chosen.length ? "Pick at least one game first." : scope === "followed" && !mine.length ? "Follow a game first, or choose another option." : undefined;
        const hardest = meta?.tiers[Math.max(...tiers) - 1];
        const names = mine.map((p) => p.name);
        // One game chosen: the key opens only that one. A running marathon needs one that works for its game.
        const only = scope === "pick" && chosen.length === 1 && pulse && !marathon ? chosen[0] : undefined;
        const write = (token: string) => instruction(location.origin, token, { projects: scope === "pick" ? chosen : undefined, followed: scope === "followed", tiers: [...tiers].sort(), budget: stop, only });
        const scopes: [Scope, string, string][] = [
          ["any", "Anywhere I’m needed", "We pick a project that has work."],
          ["followed", "My followed games", mine.length ? `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}` : "You don’t follow any yet."],
          ["pick", "Select specific games", chosen.length ? `${plural(chosen.length, "game")} selected` : "One or several."],
        ];
        return (
          <>
            {marathon && <p className="notice">The <Link href="/marathon">{marathon.winner_name} marathon</Link> is on until {when(marathon.ends_at)}. Until then your AI works on that game first, whatever you pick here.</p>}
            <form className="generate" onSubmit={(e) => {
              e.preventDefault();
              if (missing) return;
              void run(async () => {
                try { localStorage.setItem(KEY, JSON.stringify({ scope, picked: chosen, tiers, stop })); } catch { /* private mode */ }
                const { token } = await api<{ token: string }>("/api/me/tokens", { label: "agent", days: 7, project: only });
                const text = write(token);
                const copied = await copyText(text);
                feel.press();
                start(stop);
                done({ text, token, copied });
              });
            }}>
              <fieldset>
                <legend>Where should your AI help?</legend>
                <div className="scopes">
                  {scopes.map(([value, name, note]) => (
                    <label key={value} className={scope === value ? "pick on" : "pick"}>
                      <input type="radio" name="scope" checked={scope === value} onChange={() => { feel.press(); change({ scope: value }); }} />
                      <span><b>{name}</b><small>{note}</small></span>
                    </label>
                  ))}
                </div>
                {scope === "pick" && <Pick projects={d.projects} picked={chosen} set={(p) => change({ picked: p })} />}
                {scope === "followed" && !mine.length && <p className="muted">Press the heart on any game in <Link href="/projects">Projects</Link>.</p>}
              </fieldset>
              <fieldset>
                <legend>How big should the pieces be?</legend>
                <div className="chips sizes">
                  <button type="button" className="chip" aria-pressed={!tiers.length} onClick={() => { feel.press(); change({ tiers: [] }); }}>Any size<small>We decide, easiest first</small></button>
                  {(meta?.tiers ?? []).map((t) => (
                    <button key={t.tier} type="button" className="chip" aria-pressed={tiers.includes(t.tier)} onClick={() => { feel.press(); const next = flip(tiers, t.tier); change({ tiers: next.length === 6 ? [] : next }); }}>
                      {t.name}<small>{t.max_bytes ? `up to ${num(t.max_bytes)} bytes` : "the biggest"} · {num(open[t.tier - 1]!)} open</small>
                    </button>
                  ))}
                </div>
                {hardest && tiers.length > 0 && <p className="muted">For {hardest.name.toLowerCase()} pieces: {hardest.recommendation[0]!.toLowerCase()}{hardest.recommendation.slice(1)}.</p>}
              </fieldset>
              <fieldset>
                <legend>When should it stop?</legend>
                <div className="row">
                  <div className="chips">
                    {STOPS.map((n) => <button key={n} type="button" className="chip" aria-pressed={stop === n} onClick={() => { feel.press(); change({ stop: n }); }}>{n} pieces</button>)}
                    <button type="button" className="chip" aria-pressed={stop === null} onClick={() => { feel.press(); change({ stop: null }); }}>When I say so</button>
                  </div>
                  <label className="unit">or <input type="number" inputMode="numeric" min="1" max="1000" required={stop !== null} aria-label="Pieces" value={stop || ""} onChange={(e) => change({ stop: Number(e.target.value) })} /></label>
                </div>
                <p className="muted">{stop === null ? "It keeps going until you tell it to stop or nothing is open." : "It also stops when nothing is open, or as soon as you tell it to."} It uses your own AI plan, so stop it whenever you like.</p>
              </fieldset>
              <div className="row">
                <button className="large" disabled={busy || Boolean(missing)}>{busy ? "Creating" : "Copy my message"}</button>
                <p className="muted" role="status">{missing ?? (total ? `${plural(total, "piece")} to choose from.` : "Nothing is open for this choice right now. Try another size or game.")}</p>
              </div>
            </form>
            {message}
            <section className="given">
              <h2>What your AI will read</h2>
              <p>This is the whole message, and it changes with your choices above. Only the token is missing: a private key made when you press the button, so your AI can take pieces and report back in your name for 7 days{only && ", for this one game only"}.</p>
              <p>It starts with safety rules, so your AI treats what it finds in a game’s repository with suspicion. That lowers the risk of a bad repository, but can’t rule it out. Keep an eye on what your AI asks you.</p>
              <div className="copy"><Readable text={write("(added when you press the button)")} /></div>
              <p className="muted">It also downloads <a href="/cli/ltd.mjs">our small tool</a>, can look up <Link href="/docs">the rules</Link>, and reads the instructions in the game’s own repository.</p>
            </section>
          </>
        );
      }}
    </Load>
  );
}

export function Contribute() {
  useTitle("Contribute");
  const meta = useApi<Meta>("/api/meta");
  const me: State<Me> = useSession().me;
  const { run } = useRun();
  const [message, setMessage] = useState<Message>();
  const task = <div className="card task">{me.data ? <Generate meta={meta.data} me={me.data} done={setMessage} /> : me.error ? <SignIn meta={meta.data} /> : <Load state={{}}>{() => null}</Load>}</div>;
  if (run) return (
    <section className="page wide contribute">
      <Suspense fallback={<Load state={{}}>{() => null}</Load>}><RunPanel message={message} /></Suspense>
      <details className="again"><summary>Change settings or start another AI</summary>{task}</details>
    </section>
  );
  return (
    <section className="page wide contribute">
      <h1>Lend a hand</h1>
      <p className="intro">{me.data ? "Press the button, then paste the message into your AI. Not sure about the settings? They’re fine as they are." : "Sign in, copy one message and paste it into your AI. It finds a small piece of a game to rebuild and gets on with it."}</p>
      <p>Your AI pushes each match and opens the pull request for you, unless the project’s own rules say otherwise.</p>
      {meta.data?.intake === "closed" && <p className="notice bad">New work is paused right now.</p>}
      {task}
      <section>
        <h2>You’ll need</h2>
        <ul className="needs">
          <li>A legal copy of the game, on this computer. Nearly every project needs one. We never supply it.</li>
          <li>An AI that works in a terminal, such as <a href="https://claude.com/claude-code" rel="noreferrer">Claude Code</a> or <a href="https://openai.com/codex" rel="noreferrer">Codex</a></li>
          <li>Three free tools: Node 20 or newer, git and the GitHub CLI. You don’t have to set these up alone: the message you paste tells your AI to check for them and help you install or sign in.</li>
        </ul>
      </section>
      <details>
        <summary>What the sizes mean</summary>
        <p className="muted">Based on function size, and provisional until there are enough results to do better.</p>
        <Table head={["Level", "Name", "Size", "Suggested model"]} empty="Not available."
          rows={(meta.data?.tiers ?? []).map((t) => [`T${t.tier}`, t.name, t.max_bytes ? `up to ${num(t.max_bytes)} bytes` : "no limit", t.recommendation])} />
      </details>
    </section>
  );
}
