import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { clock, type State } from "./api";
import { feel } from "./feel";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const bytes = (n: number) => {
  const a = Math.abs(n);
  if (a < 1024) return `${n} ${a === 1 ? "byte" : "bytes"}`;
  return a < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1 << 20)).toFixed(2)} MB`;
};
/** Rounds, but never claims 100% or 0% unless it is exactly that. */
export const percent = (part: number, whole: number) => {
  if (!whole) return "–";
  const p = (100 * part) / whole;
  if (part >= whole) return "100%";
  if (part > 0 && p < 0.1) return "<0.1%";
  return `${Math.min(99.9, p).toFixed(1)}%`;
};
/** Distinct names with how often each appears, by name. */
export const tally = (names: (string | null)[]) => {
  const n = new Map<string, number>();
  for (const x of names) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
};
export const num = (n: number) => n.toLocaleString("en");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const ago = (t: number) => {
  const s = Math.round(t - Date.now() / 1000);
  const f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const)
    if (Math.abs(s) >= size) return f.format(Math.round(s / size), unit);
  return "just now";
};

export const useTitle = (title?: string) =>
  useEffect(() => { document.title = title ? `${title} · Left to Decompile` : "Left to Decompile"; }, [title]);

export function Load<T>({ state, children }: { state: State<T>; children: (data: T) => ReactNode }) {
  if (state.error) return <p className="notice bad" role="alert">{state.error}</p>;
  if (!state.data) return <p className="loading" role="status"><span>Loading</span></p>;
  return <>{children(state.data)}</>;
}

export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: ReactNode }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <div className="scroll">
      <table>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h || <span className="sr">Actions</span>}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export const Figure = ({ value, label }: { value: ReactNode; label: ReactNode }) => (
  <div className="figure"><dd>{value}</dd><dt>{label}</dt></div>
);

export const User = ({ login }: { login: string | null }) =>
  login ? <Link href={`/u/${login}`}>{login}</Link> : <span className="muted">private</span>;

export const Repo = ({ name }: { name: string }) => <a href={`https://github.com/${name}`} rel="noreferrer">{name}</a>;

/** Contributors as a list, not a table: a long name wraps and the numbers stay in view on a phone. */
export const Contributors = ({ people, empty }: { people: { login: string; functions: number; bytes: number; breakthroughs?: number }[]; empty: ReactNode }) =>
  people.length ? (
    <ol className="board plain">
      {people.map((p, i) => (
        <li key={p.login}>
          <span className="place">{i + 1}</span>
          <span className="who"><User login={p.login} /><small>{plural(p.functions, "piece")}{p.breakthroughs ? ` · ${plural(p.breakthroughs, "breakthrough")}` : ""}</small></span>
          <b>{bytes(p.bytes)}</b>
        </li>
      ))}
    </ol>
  ) : <p className="empty">{empty}</p>;

/** Shape carries the state as well as the word: empty, half and full. */
const STATES: Record<string, [string, string]> = {
  reported: ["○", "Reported"], verified: ["◐", "Verified"], accepted: ["●", "Accepted"], rejected: ["✕", "Rejected"], expired: ["–", "Expired"],
};
export const Status = ({ value }: { value: string }) => {
  const [mark, name] = STATES[value] ?? ["", value];
  return <span className="status"><span aria-hidden="true">{mark}</span> {name}</span>;
};

export const copyText = (text: string) => navigator.clipboard.writeText(text).then(() => true, () => false);

export function Copy({ text, label = "Copy", copied = false }: { text: string; label?: string; copied?: boolean }) {
  const [done, set] = useState(copied);
  const [failed, setFailed] = useState(false);
  useEffect(() => set(copied), [text, copied]);
  return (
    <div className="copy">
      <pre tabIndex={0}>{text}</pre>
      <button type="button" onClick={() => void copyText(text).then((ok) => { if (ok) feel.press(); set(ok); setFailed(!ok); })}>{done ? "Copied" : label}</button>
      <span role="status" className={failed ? "bad" : "sr"}>{failed ? "Your browser blocked copying. Select the text instead." : done ? "Copied" : ""}</span>
    </div>
  );
}

/** Run an action with a pending state and a visible error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return { busy, run, message: error ? <p className="notice bad" role="alert">{error}</p> : null };
}

export const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

/** Eases a number from `from` to `to` once per target. */
export function useCount(from: number, to: number, ms = 1100) {
  const [n, set] = useState(() => (reducedMotion() ? to : from));
  const start = useRef(from);
  useEffect(() => {
    if (reducedMotion() || start.current === to) return set(to);
    const a = start.current, t0 = performance.now();
    let id = requestAnimationFrame(function step(t) {
      const k = Math.min(1, Math.max(0, (t - t0) / ms));
      set(k === 1 ? to : Math.round(a + (to - a) * (1 - (1 - k) ** 4)));
      if (k < 1) id = requestAnimationFrame(step);
      else start.current = to;
    });
    return () => cancelAnimationFrame(id);
  }, [to, ms]);
  return n;
}

/** Leaves for GitHub and comes back to this page. */
export const signInHere = () => {
  sessionStorage.setItem("ltd-return", location.pathname + location.search);
  location.assign("/auth/login");
};

/** Filters live in the address, so a view can be shared and survives going back. */
export function useQuery() {
  const search = useSearch(), q = new URLSearchParams(search);
  const set = (key: string, value: string | null) => {
    if (value) q.set(key, value); else q.delete(key);
    // Straight to history: this is not a page change, so nothing scrolls or loses focus.
    history.replaceState(history.state, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
  };
  return [q, set] as const;
}

export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, name]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}
    </div>
  );
}

export const WINDOWS = [["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["all", "All"]] as const;
export type Window = (typeof WINDOWS)[number][0];
export const asWindow = (v: string | null): Window => WINDOWS.find(([w]) => w === v)?.[0] ?? "all";

interface Times { starts_at: number; ends_at: number; vote_closes_at: number }
export const marathonPhase = (m: Times, t = clock()) => (t >= m.ends_at ? "ended" : t >= m.starts_at ? "live" : t >= m.vote_closes_at ? "scheduled" : "voting");
export const nextChange = (m: Times) => ({ voting: m.vote_closes_at, scheduled: m.starts_at, live: m.ends_at, ended: m.ends_at })[marathonPhase(m)];

/** Ticks once a second. Screen readers get it by the minute instead. */
export function Countdown({ to }: { to: number }) {
  const [now, set] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => set(clock()), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.ceil(to - now)), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  const parts: [number, string][] = d ? [[d, "days"], [h, "hours"], [m, "min"]] : [[h, "hours"], [m, "min"], [s % 60, "sec"]];
  return (
    <span className="clock" role="timer" aria-label={`${d ? `${d} days ` : ""}${h} hours ${m} minutes`}>
      {parts.map(([n, unit]) => <span key={unit} aria-hidden="true"><b>{String(n).padStart(2, "0")}</b><small>{unit}</small></span>)}
    </span>
  );
}

/** Art files exactly as they sit in the repository at one revision. For maintainers and admins only. */
export const ArtFiles = ({ repo, revision, cover, banner }: { repo: string; revision: string; cover: string | null; banner: string | null }) => (
  <div className="art-files">
    {([["cover", cover, 600, 800], ["banner", banner, 1500, 500]] as const).map(([name, ext, w, h]) => ext && (
      <figure key={name}>
        <img src={`https://raw.githubusercontent.com/${repo}/${revision}/.ltd/${name}.${ext}`} alt={`${name} from the repository`} width={w} height={h} loading="lazy" />
        <figcaption>{name}.{ext}</figcaption>
      </figure>
    ))}
  </div>
);
