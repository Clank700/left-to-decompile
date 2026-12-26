import { useId, type CSSProperties } from "react";
import { Link } from "wouter";
import type { Project } from "./api";
import { Art } from "./art";
import { usePick, useSeen } from "./charts";
import { Field } from "./field";
import { bytes, num, percent, plural, useCount } from "./ui";
import "./impact.css";

/** Accepted work at one moment. */
export interface Landed { at: number; size: number }

const HOUR = 3600;
const label = (t: number, span: number) => new Date(t * 1000).toLocaleString("en", span <= 2 * 86400 ? { weekday: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", ...(span > 300 * 86400 && { year: "numeric" }) });

/**
 * Accepted bytes adding up. The line only steps where the project accepted something and stays
 * flat in between, so a quiet week looks like one. `seconds` is the time span, or none for all.
 */
export function Growth({ landed, seconds, who }: { landed: Landed[]; seconds?: number; who: string }) {
  const id = useId(), [ref, seen] = useSeen();
  const now = Date.now() / 1000, list = [...landed].sort((a, b) => a.at - b.at);
  const span = seconds ?? Math.max(6 * HOUR, (now - (list[0]?.at ?? now)) * 1.04), start = now - span;
  // At most one step per half percent of width: more could not be told apart.
  const steps: { x: number; at: number; size: number; sum: number }[] = [];
  let sum = 0;
  for (const s of list) {
    if (s.at < start) continue;
    const x = Math.min(100, Math.round((200 * (s.at - start)) / span) / 2), last = steps.at(-1);
    sum += s.size;
    if (last?.x === x) Object.assign(last, { at: s.at, size: last.size + s.size, sum });
    else steps.push({ x, at: s.at, size: s.size, sum });
  }
  const { at, props } = usePick(steps.map((s) => s.x), true, `Bytes accepted over time, ${bytes(sum)} in all.`);
  const shown = useCount(0, sum);
  if (!steps.length) return <p className="empty">Nothing accepted in this time.</p>;
  const y = (v: number) => 100 - (100 * v) / sum;
  const line = `M0 100${steps.map((s) => `H${s.x}V${y(s.sum).toFixed(2)}`).join("")}H100`;
  const pick = at === undefined ? undefined : steps[at];
  return (
    <>
      <p className="grown"><strong>{bytes(shown)}</strong> <span>of game code rebuilt by {who}</span></p>
      <figure ref={ref} className={`progress growth${seen}`}>
        <div className="chart">
          <div className="scale" aria-hidden="true">{[sum, sum / 2, 0].map((v, i) => <span key={i}>{bytes(Math.round(v)).replace("bytes", "B").replace("byte", "B")}</span>)}</div>
          <div className="plot" {...props}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop className="g0" offset="0" /><stop className="g1" offset="1" /></linearGradient></defs>
              {[0, 50, 100].map((g) => <path key={g} className="rule" d={`M0 ${g}H100`} />)}
              <g className="draw"><path fill={`url(#${id})`} d={`${line}V100Z`} /><path className="line" d={line} /></g>
              {pick && <path className="cross" d={`M${pick.x} 0V100`} />}
            </svg>
            <i className="dot" style={{ left: `${pick?.x ?? 100}%`, top: `${y(pick?.sum ?? sum)}%` }} />
            {pick && <div className={`tip ${pick.x < 25 ? "start" : pick.x > 75 ? "end" : ""}`} style={{ left: `${pick.x}%` }}><b>+{bytes(pick.size)}</b> {label(pick.at, span)}, {bytes(pick.sum)} in all</div>}
            {pick && <span className="sr" aria-live="polite">{label(pick.at, span)}: {bytes(pick.size)} accepted, {bytes(pick.sum)} in all</span>}
          </div>
        </div>
        <figcaption><span>{label(start, span)}</span><span>Now</span></figcaption>
      </figure>
    </>
  );
}

export type Share = Pick<Project, "slug" | "name" | "franchise" | "cover_url" | "banner_url"> & {
  functions: number; bytes: number;
  /** Accepted and still matching today. */
  standing: number; total_bytes: number | null; matched_bytes: number | null;
};

/** What one person changed in each game: their squares among all of its squares. */
export function Impact({ shares, yours }: { shares: Share[]; yours: boolean }) {
  return (
    <ul className="impacts">
      {shares.map((p) => {
        const total = p.total_bytes ?? 0, mine = Math.min(p.standing, total);
        // Accepted work can be ahead of the project's latest sync.
        const done = Math.max(p.matched_bytes ?? 0, mine), one = Math.round(total / mine);
        return (
          <li key={p.slug} className="card">
            <Art project={p} />
            <div className="impact-text">
              <h3><Link href={`/projects/${p.slug}`}>{p.name}</Link></h3>
              {total > 0 && mine > 0 && <p className="share"><strong>{percent(mine, total)}</strong> <span>of the whole game{yours ? " is your work" : ""}</span></p>}
              <p>{bytes(p.bytes)} in {plural(p.functions, "piece")}{total > 0 && mine > 0 && <>, {done > mine && `${percent(mine, done)} of everything rebuilt so far`}{done > mine && one > 1 && " and "}{one > 1 && `about 1 in every ${num(one)} bytes`}</>}.</p>
            </div>
            {total > 0 && (
              <div className="impact-field">
                <Field total={total} matched={done} ltd={mine} pitch={12} exact label={`${percent(mine, total)} of ${p.name} ${yours ? "is yours" : "is theirs"}, ${percent(done, total)} is rebuilt in all.`} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const ImpactKey = ({ yours }: { yours: boolean }) => (
  <p className="impact-key"><span style={{ "--k": "var(--field-ltd)" } as CSSProperties}>{yours ? "Yours" : "Theirs"}</span><span style={{ "--k": "var(--field-matched)" } as CSSProperties}>Everyone else’s</span><span style={{ "--k": "var(--field-left)" } as CSSProperties}>Still missing</span></p>
);
