import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / (1 << 20)).toFixed(2)} MiB`);
export const percent = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "–");
export const when = (t: number) => new Date(t * 1000).toLocaleString();

export function Load<T>({ state, children }: { state: { data?: T; error?: string }; children: (data: T) => ReactNode }) {
  if (state.error) return <p className="error" role="alert">{state.error}</p>;
  if (!state.data) return <p className="muted">Loading…</p>;
  return <>{children(state.data)}</>;
}

export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="scroll">
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div><b>{value}</b><span className="muted">{label}</span></div>
);

export const User = ({ login }: { login: string | null }) => (login ? <Link href={`/u/${login}`}>{login}</Link> : <span className="muted">private</span>);

export function Copy({ text }: { text: string }) {
  const [done, set] = useState(false);
  return (
    <>
      <pre>{text}</pre>
      <button type="button" className="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => set(true))}>
        {done ? "Copied" : "Copy"}
      </button>
    </>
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
  return { busy, run, message: error ? <p className="error" role="alert">{error}</p> : null };
}

export const formData = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};
