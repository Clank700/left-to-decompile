import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { clock } from "./api";
import { counted, lastSign, useRun, type Match, type Phase } from "./run";
import { ago, bytes, Copy, GitHub, num, plural } from "./ui";
import "./run.css";

const span = (s: number) => { const m = Math.max(0, Math.floor(s / 60)); return m < 1 ? "under a minute" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/** Everything the AI holds or matched is drawn from its size, the one thing LTD knows about it. */
const shape = (size: number) => {
  const cells = Math.min(160, Math.max(4, Math.ceil(size / 4))), c = Math.ceil(Math.sqrt(cells * 1.7));
  return { "--c": c, "--r": Math.ceil(cells / c) } as CSSProperties;
};
const side = (size: number) => ({ "--s": `${Math.round(Math.min(56, 18 + Math.sqrt(size) * 1.1))}px` }) as CSSProperties;

const TITLE: Record<Phase, string> = {
  waiting: "Waiting for your AI.", working: "It’s working. Your AI is on it.", between: "Your AI is between pieces.",
  empty: "Nothing open fits your choices.", lost: "We lost touch with your AI.", done: "Your run is done.", stopped: "Your AI has stopped.",
};

const LEVELS = [
  ["reported", "Reported by your AI", "It says its copy matches the original."],
  ["built", "Matched in the project’s build", "The project’s own check agrees."],
  ["accepted", "Accepted by the maintainer", "It’s part of the project now. This is what counts."],
] as const;
const level = (s: Match) => (s.status === "accepted" ? "accepted" : s.built ? "built" : "reported");

export default function RunPanel({ message }: { message?: { text: string; token: string; copied: boolean } }) {
  const { run, hide } = useRun();
  const { data, phase, budget, since, moment, error } = run!;
  const title = useRef<HTMLHeadingElement>(null);
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (message) { scrollTo(0, 0); title.current?.focus({ preventScroll: true }); } }, [message]);

  // The big moment is shown once, and only while it is news.
  const [shown, setShown] = useState<typeof moment>();
  useEffect(() => {
    if (!moment || Date.now() - moment.key > 4000) return;
    setShown(moment);
    const timer = setTimeout(() => setShown(undefined), 3600);
    return () => clearTimeout(timer);
  }, [moment]);

  const waiting = message?.copied ? "Copied. Now paste it into your AI." : message ? "Copy the message below into your AI." : "Waiting for your AI.";
  if (!data) return <section className="run waiting"><h1 ref={title} tabIndex={-1}>{message ? waiting : "Checking on your AI."}</h1>{error && <p className="notice bad" role="alert">{error}</p>}</section>;

  const good = counted(data), lost = data.submissions.length - good.length, who = data.claims.find((c) => c.agent || c.model);
  const name = who && [who.agent, who.model, who.effort && `${who.effort} effort`].filter(Boolean).join(", ");
  const project = (id: number) => data.projects.find((p) => p.id === id);
  const games = [...new Set(data.held.map((h) => project(h.project_id)?.name))].filter(Boolean).join(", ");
  const total = good.reduce((n, s) => n + s.size, 0);
  const amount = { reported: good, built: good.filter((s) => s.built), accepted: good.filter((s) => s.status === "accepted") };
  const pulls = [...new Map(good.filter((s) => s.pr_number).map((s) => [`${s.project_id}#${s.pr_number}`, s])).values()];
  const loose = good.filter((s) => !s.pr_number && s.status === "reported").length;
  const steps: [string, boolean][] = [["Message ready", true], ["AI connected", data.claims.length > 0], ["Pieces in its hands", data.held.length > 0 || good.length > 0], ["First match", good.length > 0]];
  const now = steps.findIndex(([, ok]) => !ok), latest = good.at(-1);

  const text: Record<Phase, string> = {
    waiting: "The moment your AI asks us for work, this page lights up by itself. Setting up can take a few minutes the first time, so keep an eye on your AI: it may ask you something.",
    working: `You did everything right. Leave your AI open${budget ? `; it stops after ${num(budget)} pieces.` : ", and tell it “stop” whenever you’ve had enough."}`,
    between: "It has put its last pieces down and hasn’t picked up new ones yet.",
    empty: loose >= 60 ? "It has many matches that aren’t in a pull request yet. Once it opens one, it can take more." : "It asked for work and there was none. Try another size or more games below.",
    lost: "It stopped checking in while it still held pieces, so they’re free for others again. If your AI is still open, tell it to carry on.",
    done: `It reported all ${num(budget ?? 0)} pieces you asked for. The project takes it from here.`,
    stopped: good.length ? "It holds nothing right now. What it reported stays with the project." : "It holds nothing right now and reported no matches this time. Some pieces are just hard.",
  };

  return (
    <section className={`run ${phase}`}>
      <div className="run-head">
        <h1 ref={title} tabIndex={-1}>{phase === "waiting" ? waiting : TITLE[phase]}</h1>
        <p>{text[phase]}</p>
      </div>
      {error && <p className="notice bad" role="alert">Couldn’t refresh: {error}. Trying again.</p>}

      <ol className="trail">{steps.map(([label, ok], i) => <li key={label} className={ok ? "ok" : i === now ? "now" : undefined} aria-current={i === now ? "step" : undefined}><i aria-hidden="true">{ok ? "✓" : ""}</i>{label}{ok && <span className="sr"> (done)</span>}</li>)}</ol>

      <div key={shown?.kind === "matched" ? shown.key : 0} className={`bench${shown?.kind === "matched" ? " struck" : ""}`}>
        {phase === "waiting" ? (
          <ol className="paste"><li>Open Claude Code, Codex or another AI in a terminal</li><li>Paste the message and press Enter</li><li>Read what it asks, and say yes if it sounds right</li></ol>
        ) : data.held.length ? (
          <>
            <p className="bench-note"><b>{plural(data.held.length, "piece")} in its hands</b> <span>{games}</span></p>
            <ul className="held">{data.held.map((h, i) => <li key={h.fid}><span className="piece" style={{ ...shape(h.size), "--d": `${(i % 7) * -0.43}s` } as CSSProperties} aria-hidden="true" /><small>{bytes(h.size)}</small></li>)}</ul>
          </>
        ) : <p className="bench-note"><b>Nothing in its hands</b></p>}
        {shown && (
          <div className={`impact ${shown.kind}`} aria-hidden="true">
            <strong>{shown.kind === "matched" ? `+${bytes(shown.bytes)}` : shown.kind === "accepted" ? `${plural(shown.count, "piece")} accepted` : "Connected"}</strong>
            <span>{shown.kind === "matched" ? `${shown.count === 1 ? "Match" : `${num(shown.count)} matches`} reported` : shown.kind === "accepted" ? "Your work is part of the project" : "Your AI is in"}</span>
          </div>
        )}
      </div>

      {data.claims.length > 0 && (
        <p className="vitals">
          {name && <span>{name}</span>}
          <span>Connected for {span((phase === "working" || phase === "between" ? clock() : lastSign(data)) - (data.started_at ?? since))}</span>
          <span>Last sign of life {ago(lastSign(data))}</span>
        </p>
      )}

      {data.claims.length > 0 && (
        <>
          <dl className="levels">{LEVELS.map(([key, label, note]) => (
            <div key={key} className={key}><dt><i aria-hidden="true" />{label}</dt><dd><b>{num(amount[key].length)}</b><span>{bytes(amount[key].reduce((n, s) => n + s.size, 0))}</span></dd><dd>{note}</dd></div>
          ))}</dl>
          {good.length > 0 && (
            <div className={good.length > 150 ? "wall dense" : "wall"} role="img" aria-label={`${plural(good.length, "match", "matches")}, ${bytes(total)}, each drawn as a square.`}>
              {good.map((s, i) => <i key={s.id} className={`${level(s)}${shown?.kind === "matched" && i >= good.length - shown.count ? " new" : ""}`} style={side(s.size)} title={`${bytes(s.size)}, ${project(s.project_id)?.name ?? ""}`} />)}
            </div>
          )}
          {data.submissions.length > 0 && (
            <p className="row">
              {pulls.map((s) => { const p = project(s.project_id); return p && <GitHub key={`${p.slug}${s.pr_number}`} href={`https://github.com/${p.repo}/pull/${s.pr_number}`}>Pull request #{s.pr_number} in {p.name}</GitHub>; })}
              {loose > 0 && <span className="muted">{plural(loose, "match", "matches")} not in a pull request yet</span>}
              {amount.accepted.length > 0 && <Link href="/account">See what your work adds up to</Link>}
              {lost > 0 && <span className="muted">{num(lost)} not taken by the project</span>}
            </p>
          )}
        </>
      )}
      <p className="sr" role="status">{latest ? `${plural(good.length, "match", "matches")} reported so far. ` : ""}{TITLE[phase]}</p>

      {!message && phase === "waiting" && <p className="muted">Lost the message? Make a new one below.</p>}
      {message && (
        <details className="given" open>
          <summary>{phase === "waiting" ? "This is the message, all of it" : "The message your AI got"}</summary>
          <p className="muted">It holds a private token that lets your AI take pieces and report back in your name for 7 days. It opens nothing else, and you can revoke it on your page. The message is shown only now.</p>
          <Copy text={message.text} secret={message.token} copied={message.copied} label="Copy the message" />
        </details>
      )}
      <button type="button" className="quiet" onClick={hide}>{phase === "waiting" ? "Not now" : "Hide this run"}</button>
    </section>
  );
}
