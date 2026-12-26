import { useCallback, useEffect, useState } from "react";

export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new Error(data.message ?? data.error?.replace(/_/g, " ") ?? `Request failed (${res.status})`);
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

export interface Me { login: string; avatar_url: string | null; public_profile: boolean; admin: boolean }
export interface Stats { total: number; total_bytes: number; matched: number; matched_bytes: number; open_by_tier: number[] }
export interface Point { day: string; matched_bytes: number; total_bytes: number }
export interface Project {
  slug: string; name: string; summary: string; repo_full_name: string; target: string; platform: string; arch: string; compiler: string;
  maintainer: string; legal_basis: string | null; paused: number; instructions_revision: string | null; last_revision: string | null;
  last_sync_at: number | null; stats: Stats | null;
}
export type Listed = Project & { history: Point[] };
export interface Tier { tier: number; name: string; max_bytes: number | null; recommendation: string }
export interface Meta { intake: string; signin: boolean; terms: { version: string; text: string }; tiers: Tier[] }
