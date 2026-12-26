import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import type { State } from "./api";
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
