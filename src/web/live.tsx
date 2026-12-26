import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { clock } from "./api";
import { useSession } from "./session";
import { ago, bytes, marathonPhase, plural, reducedMotion, Status, User } from "./ui";

/** A line docked in the header, so it never covers content. It shows what is really happening, including nothing. */
export function Live() {
  const { pulse } = useSession();
  const [open, setOpen] = useState(false);
  const [turn, setTurn] = useState(0);
  const [at] = useLocation();
  const box = useRef<HTMLElement>(null);
  const newest = pulse?.recent[0], known = useRef<string>(undefined);
  const id = newest && `${newest.project}${newest.at}${newest.status}${newest.size}`;
  const fresh = Boolean(id && known.current && known.current !== id && clock() - newest!.at < 600);

  const lines: string[] = [];
  if (pulse) {
    const { working: w, last_day: d, marathon: m } = pulse;
    if (fresh && newest) lines.push(`Just in: ${bytes(newest.size)} of ${newest.project_name}`);
    if (m && marathonPhase(m) === "live") lines.push(`Marathon on now${m.winner_name ? `: ${m.winner_name}` : ""}`);
    if (w.functions) lines.push(`${plural(w.agents, "AI")} working on ${plural(w.functions, "piece")}`);
    if (d.functions) lines.push(`${bytes(d.bytes)} rebuilt in 24 hours`);
    if (newest && !fresh) lines.push(`Last match ${ago(newest.at)}`);
    if (!lines.length) lines.push("Quiet right now");
  }
  const count = lines.length;

  // Each refresh runs through the lines twice and then rests.
  useEffect(() => {
    setTurn(0);
    if (count < 2 || reducedMotion()) return;
    let n = 0;
    const timer = setInterval(() => {
      setTurn(++n);
      if (n >= count * 2) clearInterval(timer);
    }, 5000);
    return () => clearInterval(timer);
  }, [pulse?.now, count]);
  useEffect(() => () => { known.current = id; }, [id]);
  useEffect(() => { if (id && !known.current) known.current = id; }, [id]);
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
  const busy = pulse.working.functions > 0, m = pulse.marathon;
  return (
    <aside className="pulse" ref={box} aria-label="Happening now">
      <button type="button" aria-expanded={open} aria-label={`Happening now: ${lines[turn % count]}`} onClick={() => setOpen(!open)}>
        <i key={pulse.now} className={busy ? "on" : ""} aria-hidden="true" />
        <span key={lines[turn % count]} className="line">{lines[turn % count]}</span>
      </button>
      {open && (
        <div className="pulse-panel">
          <dl>
            <div><dd>{pulse.working.agents}</dd><dt>{pulse.working.agents === 1 ? "AI working" : "AIs working"}</dt></div>
            <div><dd>{pulse.working.functions}</dd><dt>pieces in hand</dt></div>
            <div><dd>{bytes(pulse.last_day.bytes)}</dd><dt>in 24 hours</dt></div>
          </dl>
          {m && <p><Link href="/marathon">{{ voting: "Vote for the next marathon", scheduled: "Next marathon", live: "Marathon on now", ended: "Marathon results" }[marathonPhase(m, clock())]}{m.winner_name && `: ${m.winner_name}`}</Link></p>}
          {pulse.recent.length ? (
            <ul>
              {pulse.recent.slice(0, 5).map((r, i) => (
                <li key={i}><Link href={`/projects/${r.project}`}>{r.project_name}</Link><b>{bytes(r.size)}</b>
                  <span><Status value={r.status} />{r.breakthrough ? ", breakthrough" : ""} · <User login={r.login} /> · {ago(r.at)}</span></li>
              ))}
            </ul>
          ) : <p className="muted">Nothing reported yet. The first match will show up here.</p>}
          <p><Link href="/activity">All activity</Link></p>
        </div>
      )}
    </aside>
  );
}
