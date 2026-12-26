import { useCallback, useEffect, useState } from "react";

export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new Error(data.message ?? data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export function useApi<T>(path: string) {
  const [state, set] = useState<{ path?: string; data?: T; error?: string }>({});
  const reload = useCallback(
    () => api<T>(path).then((data) => set({ path, data }), (e: Error) => set({ path, error: e.message })),
    [path],
  );
  useEffect(() => void reload(), [reload]);
  // Never show the previous page's data while the next one loads.
  return { ...(state.path === path ? state : {}), reload };
}

export interface Me { login: string; avatar_url: string | null; public_profile: boolean; admin: boolean }
export interface Stats { total: number; total_bytes: number; matched: number; matched_bytes: number; open_by_tier: number[] }
export interface Project {
  slug: string; name: string; summary: string; repo_full_name: string; target: string; platform: string; arch: string; compiler: string;
  maintainer: string; legal_basis: string; paused: number; instructions_revision: string | null; last_revision: string | null;
  last_sync_at: number | null; stats: Stats | null;
}
export interface Meta {
  intake: string; signin: boolean; terms: { version: string; text: string };
  tiers: { tier: number; name: string; max_bytes: number | null; recommendation: string }[];
}
