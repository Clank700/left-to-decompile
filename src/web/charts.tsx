import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

const DAY = 86_400_000;
const dayIndex = (day: string) => Date.parse(day) / DAY;
export const shortDay = (index: number) =>
  new Date(index * DAY).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });

export interface Reading { day: string; value: number; text: ReactNode }

const today = () => Math.floor(Date.now() / DAY);

/** Charts wait to draw themselves until they are on screen. */
function useSeen() {
  const ref = useRef<HTMLElement>(null);
  const [seen, set] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => { if (e!.isIntersecting) { set(true); o.disconnect(); } }, { threshold: 0.25 });
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, seen ? " seen" : ""] as const;
}

/** Shared pointer and keyboard reading for both charts: snaps to the nearest real reading. */
function usePick(xs: number[], interactive: boolean, label: string) {
  const [at, setAt] = useState<number>();
  const move = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect(), x = (100 * (e.clientX - box.left)) / box.width;
    setAt(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best]! - x) ? i : best), 0));
  };
  const key = (e: KeyboardEvent) => {
    const last = xs.length - 1, now = at ?? last;
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setAt(Math.min(last, Math.max(0, next)));
  };
  const props = {
    onPointerMove: move, onPointerDown: move, onPointerLeave: () => setAt(undefined),
    ...(interactive
      ? { tabIndex: 0, role: "group", "aria-label": `${label} Use the left and right arrow keys to read each point.`, onKeyDown: key, onFocus: () => setAt((v) => v ?? xs.length - 1), onBlur: () => setAt(undefined) }
      : { role: "img", "aria-label": label }),
  };
  return { at, props };
}

function Tip({ x, reading, live }: { x: number; reading: Reading; live: boolean }) {
  return (
    <>
      <div className={`tip ${x < 25 ? "start" : x > 75 ? "end" : ""}`} style={{ left: `${x}%` }}><b>{shortDay(dayIndex(reading.day))}</b> {reading.text}</div>
      {live && <span className="sr" aria-live="polite">{shortDay(dayIndex(reading.day))} {reading.text}</span>}
    </>
  );
}

/**
 * Progress over time. The window runs from the first reading to today and is at least
 * 30 days, so a new project shows room to grow instead of one stretched value. The
 * dashed tail means "no newer reading".
 */
export function Progress({ readings, label, large = false, small = false }: { readings: Reading[]; label: string; large?: boolean; small?: boolean }) {
  const id = useId();
  const [ref, seen] = useSeen();
  const [zoom, setZoom] = useState(false);
  const now = Math.max(today(), dayIndex(readings.at(-1)!.day)), first = dayIndex(readings[0]!.day);
  const span = Math.max(29, now - first);
  const xs = readings.map((r) => (100 * (dayIndex(r.day) - first)) / span);
  const { at, props } = usePick(xs, large, label);

  const values = readings.map((r) => r.value), least = Math.min(...values), most = Math.max(...values);
  const pad = Math.max((most - least) * 0.15, 0.05);
  const lo = zoom ? Math.max(0, least - pad) : 0, hi = zoom ? Math.min(100, most + pad) : 100;
  const y = (v: number) => 100 - (100 * (v - lo)) / (hi - lo);
  const digits = hi - lo < 1 ? 2 : hi - lo < 10 ? 1 : 0;

  const end = xs.at(-1)!, level = y(values.at(-1)!);
  const line = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y(values[i]!).toFixed(2)}`).join("");
  const shown = at ?? readings.length - 1;
  return (
    <figure ref={ref} className={`progress${large ? " large" : ""}${small ? " small" : ""}${seen}`}>
      {large && readings.length > 1 && least !== most && (
        <div className="segmented" role="group" aria-label="Vertical scale">
          <button type="button" aria-pressed={!zoom} onClick={() => setZoom(false)}>Full scale</button>
          <button type="button" aria-pressed={zoom} onClick={() => setZoom(true)}>Zoom in</button>
        </div>
      )}
      <div className="chart">
        {!small && <div className="scale" aria-hidden="true">{[hi, (hi + lo) / 2, lo].map((v, i) => <span key={i}>{v.toFixed(digits)}%</span>)}</div>}
        <div className="plot" {...props}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop className="g0" offset="0" /><stop className="g1" offset="1" /></linearGradient></defs>
            {[0, 50, 100].map((g) => <path key={g} className="rule" d={`M0 ${g}H100`} />)}
            <g className="draw">
              <path fill={`url(#${id})`} d={`${line}L${end} 100L0 100Z`} />
              <path className="line" d={line} />
            </g>
            {end < 100 && <path className="tail" d={`M${end} ${level}H100`} />}
            {at !== undefined && <path className="cross" d={`M${xs[at]} 0V100`} />}
          </svg>
          {readings.length <= 12 && !small && xs.map((x, i) => <i key={i} className="dot small" style={{ left: `${x}%`, top: `${y(values[i]!)}%` }} />)}
          <i className="dot" style={{ left: `${xs[shown]}%`, top: `${y(values[shown]!)}%` }} />
          {readings.length === 1 && !small && at === undefined && <span className="note" style={{ left: `${end}%`, top: `${level}%` }}>First reading</span>}
          {at !== undefined && <Tip x={xs[at]!} reading={readings[at]!} live={large} />}
        </div>
      </div>
      {!small && <figcaption><span>{shortDay(first)}</span><span>{now - first >= 29 ? "Today" : shortDay(first + span)}</span></figcaption>}
    </figure>
  );
}

/** One bar per day that has an amount. Losses hang below the line and are hollow. */
export function Days({ readings, label, limit = 90 }: { readings: Reading[]; label: string; limit?: number }) {
  const [ref, seen] = useSeen();
  const now = Math.max(today(), dayIndex(readings.at(-1)!.day));
  const first = Math.max(dayIndex(readings[0]!.day), now - limit + 1), count = Math.max(30, now - first + 1);
  const shown = readings.filter((r) => dayIndex(r.day) >= first);
  const step = 100 / count, xs = shown.map((r) => (dayIndex(r.day) - first + 0.5) * step);
  const { at, props } = usePick(xs, true, label);
  if (!shown.length) return <p className="empty">Nothing in the last {limit} days.</p>;
  const hi = Math.max(1, ...shown.map((r) => r.value)), lo = Math.min(0, ...shown.map((r) => r.value));
  const y = (v: number) => (100 * (hi - v)) / (hi - lo);
  return (
    <figure ref={ref} className={`days${seen}`}>
      <div className="plot" {...props}>
        <svg aria-hidden="true">
          {shown.map((r, i) => (
            <rect key={r.day} className={`${r.value < 0 ? "loss" : ""}${i === at ? " on" : ""}`} rx="2" x={`${xs[i]! - step * 0.36}%`} width={`${step * 0.72}%`}
              y={`${y(Math.max(0, r.value))}%`} height={`${Math.max(1, Math.abs(y(r.value) - y(0)))}%`} style={{ animationDelay: `${Math.round(xs[i]! * 5)}ms` }} />
          ))}
          <line x1="0" x2="100%" y1={`${y(0)}%`} y2={`${y(0)}%`} />
        </svg>
        {at !== undefined && <Tip x={xs[at]!} reading={shown[at]!} live />}
      </div>
      <figcaption><span>{shortDay(first)}</span><span>{first + count - 1 === now ? "Today" : shortDay(first + count - 1)}</span></figcaption>
    </figure>
  );
}
