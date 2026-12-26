import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Me } from "./api";
import { feel } from "./feel";

/** One contributor's own run, exactly as the server has it. LTD knows ids and sizes, never names or progress. */
export interface Claim { id: string; project_id: number; created_at: number; expires_at: number; model: string | null; effort: string | null; agent: string | null; seen_at: number; lapsed: number }
export interface Held { fid: string; size: number; project_id: number }
export interface Match extends Held { id: number; status: string; built: number; pr_number: number | null; created_at: number }
export interface RunData {
  now: number; started_at: number | null; claims: Claim[]; held: Held[]; submissions: Match[];
  projects: { id: number; slug: string; name: string; repo: string }[]; more: boolean; cursor: number;
}
/** `from` is the submission id the run starts after; `seen` and `accepted` are what this browser already celebrated. */
interface Saved { since: number; budget: number | null; from?: number; seen?: number; accepted?: number; connected?: boolean }
export interface Moment { key: number; kind: "connected" | "matched" | "accepted"; count: number; bytes: number }
export type Phase = "waiting" | "working" | "between" | "empty" | "lost" | "done" | "stopped";

const KEY = "ltd-run", HIDDEN = "ltd-run-hidden";
const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? "null") as unknown; } catch { return null; } };
const write = (key: string, value: unknown) => { try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* lasts for this visit */ } };

export const counted = (d: RunData) => d.submissions.filter((s) => s.status !== "rejected" && s.status !== "expired");
export const lastSign = (d: RunData) => Math.max(0, ...d.claims.map((c) => c.seen_at), d.submissions.at(-1)?.created_at ?? 0);

export function phaseOf(d: RunData, budget: number | null): Phase {
  const newest = d.claims[0];
  if (d.held.length) return "working";
  if (!newest) return "waiting";
  if (budget && counted(d).length >= budget) return "done";
  if (newest.lapsed) return "lost";
  // Released claims end when they are put down; a claim still running with nothing left in it says nothing.
  if (d.now - Math.max(lastSign(d), newest.expires_at <= d.now ? newest.expires_at : 0) > 20 * 60) return "stopped";
  // A claim that found nothing is stored already expired.
  return newest.expires_at === newest.created_at ? "empty" : "between";
}

interface Run { data?: RunData; phase: Phase; budget: number | null; since: number; moment?: Moment; error?: string }
const Context = createContext<{ run?: Run; start: (budget: number | null) => void; hide: () => void }>(null!);
export const useRun = () => use(Context);

const SECOND = 1000, MINUTE = 60 * SECOND;
/** Requests cost quota, so the pace follows how likely it is that someone is watching. Undefined means stop. */
function pace(phase: Phase, idle: number, age: number) {
  if (phase === "done" || phase === "stopped" || idle > 120 * MINUTE) return undefined;
  if (idle > 10 * MINUTE) return 2 * MINUTE;
  return phase === "waiting" && age < 10 * MINUTE ? 15 * SECOND : 30 * SECOND;
}

export function RunProvider({ me, children }: { me?: Me; children: ReactNode }) {
  const [saved, setSaved] = useState(() => read(KEY) as Saved | null);
  const [state, set] = useState<{ since?: number; data?: RunData; error?: string }>({});
  const [moment, setMoment] = useState<Moment>();
  const note = useRef(saved);
  const keep = useCallback((s: Saved | null) => { note.current = s; write(KEY, s); }, []);
  const signedIn = Boolean(me), since = saved?.since;

  // Another device, or a run from before this page knew about runs: look once for recent work.
  useEffect(() => {
    if (!signedIn || since !== undefined) return;
    let gone = false;
    const from = Math.max(Math.floor(Date.now() / 1000) - 12 * 3600, Number(read(HIDDEN)) || 0);
    void api<RunData>(`/api/me/run?since=${from}`).then((d) => {
      if (gone || !d.claims.length) return;
      const found = { since: d.started_at!, budget: null, from: (d.submissions[0]?.id ?? d.cursor + 1) - 1, seen: d.cursor, connected: true };
      keep(found);
      setSaved(found);
    }, () => { /* nothing to show */ });
    return () => { gone = true; };
  }, [signedIn, since, keep]);

  useEffect(() => {
    if (!signedIn || since === undefined) return;
    let timer = 0, input = Date.now(), last = 0, gone = false, busy = false, turn = 0, data: RunData | undefined;

    const refresh = async () => {
      const mine = note.current!;
      // Every tenth time look at the whole run again, because old reports get verified and accepted.
      const full = !data || turn++ % 10 === 0;
      let from = full ? mine.from : data!.cursor;
      const got: Match[] = [];
      let d: RunData;
      do {
        d = await api<RunData>(`/api/me/run?since=${mine.since}${from === undefined ? "" : `&from=${from}`}`);
        got.push(...d.submissions);
        from = d.cursor;
      } while (d.more);
      if (gone || note.current?.since !== mine.since) return;
      const projects = new Map([...(data?.projects ?? []), ...d.projects].map((p) => [p.id, p]));
      data = { ...d, submissions: full ? got : [...data!.submissions, ...got], projects: [...projects.values()] };
      set({ since: mine.since, data });

      const accepted = data.submissions.filter((s) => s.status === "accepted").length, connected = data.claims.length > 0;
      const fresh = mine.seen === undefined ? [] : counted(data).filter((s) => s.id > mine.seen!);
      const sum = (list: Match[]) => ({ count: list.length, bytes: list.reduce((n, s) => n + s.size, 0) });
      const key = Date.now();
      if (fresh.length) {
        setMoment({ key, kind: "matched", ...sum(fresh) });
        feel.slam(fresh.length);
      } else if (mine.accepted !== undefined && accepted > mine.accepted) {
        setMoment({ key, kind: "accepted", count: accepted - mine.accepted, bytes: 0 });
        feel.done();
      } else if (connected && !mine.connected) {
        setMoment({ key, kind: "connected", count: data.held.length, bytes: 0 });
        feel.done();
      }
      keep({ ...mine, from: mine.from ?? (got[0]?.id ?? d.cursor + 1) - 1, seen: Math.max(mine.seen ?? 0, d.cursor), accepted, connected });
    };

    const plan = () => {
      if (timer || busy || gone || document.hidden) return;
      const wait = data ? pace(phaseOf(data, note.current?.budget ?? null), Date.now() - input, Date.now() - since * SECOND) : 0;
      if (wait === undefined) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden) return;
        busy = true;
        last = Date.now();
        void refresh().catch((e: Error) => { if (!gone) set((s) => ({ ...s, error: e.message })); last += MINUTE; })
          .then(() => { busy = false; plan(); });
      }, Math.max(0, last + wait - Date.now()));
    };
    const active = () => {
      const away = Date.now() - input > 10 * MINUTE;
      input = Date.now();
      if (away) { clearTimeout(timer); timer = 0; }
      plan();
    };
    const shown = () => {
      if (document.hidden) return;
      // Coming back shows what happened meanwhile, even for a run that had ended.
      if (Date.now() - last > 5 * MINUTE) data = undefined;
      active();
    };
    const events = ["pointermove", "pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => addEventListener(e, active, { passive: true }));
    document.addEventListener("visibilitychange", shown);
    plan();
    return () => {
      gone = true;
      clearTimeout(timer);
      events.forEach((e) => removeEventListener(e, active));
      document.removeEventListener("visibilitychange", shown);
    };
  }, [signedIn, since, keep]);

  const data = state.since === since ? state.data : undefined;
  const hide = useCallback(() => {
    write(HIDDEN, Math.floor(Date.now() / 1000));
    keep(null);
    setSaved(null);
    setMoment(undefined);
  }, [keep]);
  const start = (budget: number | null) => {
    // A second message while the first AI still holds work belongs to the same run.
    const next: Saved = data?.held.length && note.current ? { ...note.current, budget } : { since: Math.floor((data?.now ?? Date.now() / 1000)), budget };
    keep(next);
    setSaved(next);
    setMoment(undefined);
  };
  // A finished run leaves the header a day after its last sign of life.
  const over = data && Date.now() / 1000 - Math.max(since ?? 0, lastSign(data)) > 86400 && !data.held.length;
  useEffect(() => { if (over) hide(); }, [over, hide]);

  const budget = saved?.budget ?? null;
  const run: Run | undefined = signedIn && saved ? { data, phase: data ? phaseOf(data, budget) : "waiting", budget, since: saved.since, moment, error: state.error } : undefined;
  return <Context value={{ run, start, hide }}>{children}</Context>;
}
