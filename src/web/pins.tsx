import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

/** The edge connector: a plated contact is matched, a bare one is left. */
export function Connector({ part, whole, label }: { part: number; whole: number; label: string }) {
  // Snapped to whole contacts; the first and last only plate when that is literally true.
  const width = !whole || part <= 0 ? 0 : part >= whole ? "100%" : `clamp(12px, round(${(100 * part) / whole}%, 12px), calc(100% - 12px))`;
  return (
    <div className="connector" role="img" aria-label={label}>
      <i style={{ width }} />
    </div>
  );
}

const DAY = 86_400_000;
const dayIndex = (day: string) => Date.parse(day) / DAY;
export const shortDay = (index: number) =>
  new Date(index * DAY).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });

export interface Reading { day: string; value: number; text: ReactNode }

/**
 * One pin per day. `level` holds the last reading between syncs (drawn thinner, and
 * said so in the tooltip); `amount` draws only days that have one. The window is at
 * least 30 days from the first reading, so a new project shows its days still to come
 * rather than a stretched single value. `note` labels the latest reading in that space.
 */
export function Timeline({ readings, max, mode, label, interactive = false, axis, note, limit = 90 }: {
  readings: Reading[]; max?: number; mode: "level" | "amount"; label: string; interactive?: boolean; axis?: string[]; note?: string; limit?: number;
}) {
  const [at, setAt] = useState<number>();
  if (!readings.length) return null;
  const today = Math.max(Math.floor(Date.now() / DAY), dayIndex(readings.at(-1)!.day));
  const first = Math.max(dayIndex(readings[0]!.day), today - limit + 1);
  const count = Math.max(30, today - first + 1);
  const known = new Map(readings.map((r) => [dayIndex(r.day), r]));
  const hi = max ?? Math.max(1, ...readings.map((r) => r.value));
  const lo = max === undefined ? Math.min(0, ...readings.map((r) => r.value)) : 0;
  const y = (v: number) => (100 * (hi - v)) / (hi - lo);

  // Carry in the last reading from before the window, if there is one.
  let held = mode === "level" ? readings.filter((r) => dayIndex(r.day) < first).at(-1) : undefined;
  const pins = Array.from({ length: count }, (_, i) => {
    const day = first + i;
    const reading = known.get(day);
    if (reading && mode === "level") held = reading;
    return { day, future: day > today, exact: Boolean(reading), reading: reading ?? (day <= today ? held : undefined) };
  });
  const step = 100 / count;
  const active = at === undefined ? undefined : pins[at];

  const move = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * count);
    setAt(i >= 0 && i <= today - first ? i : undefined);
  };
  const key = (e: KeyboardEvent) => {
    const last = today - first, now = at ?? last;
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setAt(Math.min(last, Math.max(0, next)));
  };
  const say = (p: (typeof pins)[number]) => (
    <><b>{shortDay(p.day)}</b> {p.reading ? p.reading.text : "nothing"}{p.reading && !p.exact ? " (no sync, last reading)" : ""}</>
  );

  return (
    <figure className="timeline">
      <div className={axis ? "plot with-axis" : "plot"}>
        {axis && <div className="axis" aria-hidden="true">{axis.map((a) => <span key={a}>{a}</span>)}</div>}
        <div className="pins" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(undefined)}
          {...(interactive ? { tabIndex: 0, onKeyDown: key, onFocus: () => setAt((v) => v ?? today - first), onBlur: () => setAt(undefined), role: "group", "aria-label": `${label} Use the left and right arrow keys to read each day.` } : {})}>
          <svg role={interactive ? "presentation" : "img"} aria-label={interactive ? undefined : label}>
            {pins.map((p, i) => {
              const v = p.reading?.value;
              const wide = p.exact ? 0.76 : 0.46;
              const top = v === undefined ? 0 : y(Math.max(v, 0)), bottom = v === undefined ? 0 : y(Math.min(v, 0));
              return (
                <g key={p.day} className={i === at ? "on" : undefined}>
                  <rect className={p.future ? "bare future" : "bare"} x={`${(i + 0.44) * step}%`} width={`${0.12 * step}%`} y="0" height="100%" />
                  {v !== undefined && v !== 0 && (
                    <rect className={v < 0 ? "plated loss" : "plated"} x={`${(i + (1 - wide) / 2) * step}%`} width={`${wide * step}%`}
                      y={`${top}%`} height={`${Math.max(0.8, bottom - top)}%`} style={{ animationDelay: `${Math.round((i / count) * 600)}ms` }} />
                  )}
                </g>
              );
            })}
          </svg>
          {note && !active && today < first + count - 1 && (
            <span className="note" aria-hidden="true" style={{ left: `${(today - first + 1.1) * step}%`, bottom: `max(1rem, ${100 - y(held?.value ?? 0)}%)` }}>{note}</span>
          )}
          {active && (
            <div className={`tip ${at! < count * 0.3 ? "start" : at! > count * 0.7 ? "end" : ""}`} style={{ left: `${(at! + 0.5) * step}%` }}>{say(active)}</div>
          )}
          {interactive && <span className="sr" aria-live="polite">{active && say(active)}</span>}
        </div>
      </div>
      <figcaption>
        <span>{shortDay(first)}</span>
        <span>{today === first + count - 1 ? "Today" : shortDay(first + count - 1)}</span>
      </figcaption>
    </figure>
  );
}
