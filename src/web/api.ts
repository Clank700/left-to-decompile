import { useCallback, useEffect, useState } from "react";

export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new Error((data.message ?? data.error)?.replace(/^[a-z]+(_[a-z]+)+$/, (code) => code.replace(/_/g, " ")) ?? `Request failed (${res.status})`);
  return data as T;
}

/** Public responses only. They paint instantly on the next visit while a fresh copy loads. */
const seen = new Map<string, unknown>();
const isPublic = (path: string) => !/^\/api\/(me|maintain|admin)\b/.test(path);
export const peek = <T,>(path: string) => seen.get(path) as T | undefined;

export interface State<T> { data?: T; error?: string }

export function useApi<T>(path: string) {
  const [state, set] = useState<State<T> & { path?: string }>({});
  const reload = useCallback(
    () =>
      api<T>(path).then(
        (data) => {
          if (isPublic(path)) seen.set(path, data);
          set({ path, data });
        },
        (e: Error) => set({ path, error: e.message }),
      ),
    [path],
  );
  useEffect(() => void reload(), [reload]);
  // Never show another path's data while this one loads.
  const current: State<T> = state.path === path ? state : { data: peek<T>(path) };
  return { data: current.data, error: current.error, reload };
}

/** Seconds. Follows the server when this computer's clock is badly off; small gaps are just caching. */
let skew = 0;
export const clock = () => Date.now() / 1000 + skew;

const QUIET = 10 * 60_000;
/**
 * Refreshes itself, but gently: at most once a minute, only while the tab is visible,
 * and not at all after ten minutes without input. The free plan pays for every request.
 */
export function useLive<T extends { now: number }>(path: string, every = 60_000) {
  const [state, set] = useState<State<T>>({ data: peek<T>(path) });
  useEffect(() => {
    let timer = 0, last = 0, input = Date.now(), gone = false;
    const plan = () => {
      if (timer || gone || document.hidden || Date.now() - input > QUIET) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden || Date.now() - input > QUIET) return;
        last = Date.now();
        void api<T>(path).then((data) => {
          const off = data.now - Date.now() / 1000;
          skew = Math.abs(off) > 120 ? off : 0;
          seen.set(path, data);
          if (!gone) set({ data });
        }, (e: Error) => { if (!gone) set((s) => ({ data: s.data, error: e.message })); }).then(plan);
      }, Math.max(0, last + every - Date.now()));
    };
    const active = () => { input = Date.now(); plan(); };
    const events = ["pointermove", "pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => addEventListener(e, active, { passive: true }));
    const shown = () => { if (!document.hidden) active(); };
    document.addEventListener("visibilitychange", shown);
    plan();
    return () => {
      gone = true;
      clearTimeout(timer);
      events.forEach((e) => removeEventListener(e, active));
      document.removeEventListener("visibilitychange", shown);
    };
  }, [path, every]);
  return state;
}

export interface Follow { kind: "project" | "console" | "franchise"; value: string }
export interface Me { login: string; avatar_url: string | null; public_profile: boolean; admin: boolean; follows: Follow[] }
export interface Pulse {
  now: number;
  working: { agents: number; people: number; functions: number };
  last_day: { functions: number; bytes: number };
  recent: { status: string; size: number; breakthrough: number; at: number; project: string; project_name: string; login: string | null }[];
  marathon: { id: number; starts_at: number; ends_at: number; vote_closes_at: number; winner: string | null; winner_name: string | null } | null;
}
export interface Stats { total: number; total_bytes: number; matched: number; matched_bytes: number; open_by_tier: number[] }
export interface Point { day: string; matched_bytes: number; total_bytes: number }
export interface Project {
  slug: string; name: string; summary: string; repo_full_name: string; target: string; platform: string; arch: string; compiler: string;
  maintainer: string; legal_basis: string | null; paused: number; instructions_revision: string | null; last_revision: string | null;
  last_sync_at: number | null; stats: Stats | null; franchise: string | null; marathon_ready: number; cover_url: string | null; banner_url: string | null;
}
export type Listed = Project & { history: Point[] };
export interface Tier { tier: number; name: string; max_bytes: number | null; recommendation: string }
export interface Meta { intake: string; signin: boolean; terms: { version: string; text: string }; tiers: Tier[]; platforms: Record<string, string[]> }
