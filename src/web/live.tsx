import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { clock } from "./api";
import { counted, useRun, type Phase } from "./run";
import { useSession } from "./session";
import { bytes, marathonPhase, num, plural } from "./ui";

const MINE: Record<Phase, string> = {
  waiting: "Waiting for your AI", working: "Your AI is working", between: "Your AI is between pieces", empty: "Nothing open for your AI",
  lost: "Lost touch with your AI", done: "Your run is done", stopped: "Your AI has stopped",
};

/** Docked in the header, so it never covers content. Your own run comes first; otherwise the calm total. */
export function Live() {
  return useRun().run ? <Yours /> : <Everyone />;
}

function Yours() {
  const { data, phase, moment } = useRun().run!;
  const matched = data ? counted(data).length : 0;
  const text = !data ? "Checking on your AI" : phase === "working" && !matched ? `${MINE.working} on ${plural(data.held.length, "piece")}` : MINE[phase];
  return (
    <aside className="pulse mine" aria-label="Your AI">
      <Link href="/contribute" className={`button ${phase}`} aria-label={`${text}${matched ? `, ${num(matched)} reported` : ""}. See your run.`}>
        <i aria-hidden="true" />
        <span className="line">{text}</span>
        {matched > 0 && <b key={moment?.kind === "matched" ? moment.key : 0} className={moment?.kind === "matched" ? "hit" : undefined}>{num(matched)} reported</b>}
      </Link>
    </aside>
  );
}

/**
 * Everyone else's work, as totals only. It never names a person, reacts to a single match, moves or
 * makes a sound, so it reads the same with three AIs or three thousand.
 */
function Everyone() {
  const { pulse } = useSession();
  const [open, setOpen] = useState(false);
  const [at] = useLocation();
  const box = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [at]);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    addEventListener("pointerdown", out);
    addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", esc); };
  }, [open]);

  // The empty box keeps its place, so nothing jumps when the numbers arrive.
  if (!pulse) return <aside className="pulse" />;
  const { working: w, last_day: d, marathon: m } = pulse;
  const line = m && marathonPhase(m) === "live" ? `Marathon on now${m.winner_name ? `: ${m.winner_name}` : ""}`
    : w.agents ? `${plural(w.agents, "AI")} working now`
    : d.functions ? `${bytes(d.bytes)} rebuilt in 24 hours` : "Quiet right now";
  return (
    <aside className="pulse" ref={box} aria-label="Happening now">
      <button type="button" aria-expanded={open} aria-label={`Happening now: ${line}`} onClick={() => setOpen(!open)}>
        <i className={w.agents ? "on" : ""} aria-hidden="true" />
        <span className="line">{line}</span>
      </button>
      {open && (
        <div className="pulse-panel">
          <dl>
            <div><dd>{num(w.agents)}</dd><dt>{w.agents === 1 ? "AI working" : "AIs working"}</dt></div>
            <div><dd>{num(w.functions)}</dd><dt>pieces in hand</dt></div>
            <div><dd>{bytes(d.bytes)}</dd><dt>in 24 hours</dt></div>
          </dl>
          {m && <p><Link href="/marathon">{{ voting: "Vote for the next marathon", scheduled: "Next marathon", live: "Marathon on now", ended: "Marathon results" }[marathonPhase(m, clock())]}{m.winner_name && `: ${m.winner_name}`}</Link></p>}
          <p><Link href="/activity">All activity</Link></p>
        </div>
      )}
    </aside>
  );
}
