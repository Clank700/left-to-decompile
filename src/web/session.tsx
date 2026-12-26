import { createContext, use, useState, type ReactNode } from "react";
import { api, useApi, useLive, type Follow, type Me, type Project, type Pulse, type State } from "./api";
import { feel } from "./feel";
import { RunProvider } from "./run";
import { signInHere } from "./ui";

interface Session { me: State<Me>; pulse?: Pulse; follow: (f: Follow, on: boolean) => Promise<void> }
const Context = createContext<Session>(null!);
export const useSession = () => use(Context);

const same = (a: Follow, b: Follow) => a.kind === b.kind && a.value === b.value;

export function SessionProvider({ children }: { children: ReactNode }) {
  const loaded = useApi<Me>("/api/me");
  // Totals for everyone barely change in five minutes, and each visitor pays for each look.
  const pulse = useLive<Pulse>("/api/pulse", 5 * 60_000).data;
  const [changed, setChanged] = useState<Follow[]>();
  const me: State<Me> = loaded.data && changed ? { data: { ...loaded.data, follows: changed } } : loaded;
  const follow = async (f: Follow, on: boolean) => {
    const edit = (add: boolean) => setChanged((now) => {
      const rest = (now ?? loaded.data!.follows).filter((x) => !same(x, f));
      return add ? [...rest, f] : rest;
    });
    // Show it at once; put it back if the server disagrees.
    edit(on);
    try {
      await api("/api/me/follows", { ...f, follow: on });
    } catch (e) {
      edit(!on);
      throw e;
    }
  };
  return <Context value={{ me, pulse, follow }}><RunProvider me={me.data}>{children}</RunProvider></Context>;
}

/** Followed directly, or through its console or franchise. */
export const isFollowed = (me: Me | undefined, p: Pick<Project, "slug" | "platform" | "franchise">) =>
  Boolean(me?.follows.some((f) => f.value === { project: p.slug, console: p.platform, franchise: p.franchise }[f.kind]));

/** A heart. Signed out, it leads to sign-in and back to the same page. */
export function FollowButton({ kind, value, name, text = "Follow", icon = false }: Follow & { name: string; text?: string; icon?: boolean }) {
  const { me, follow } = useSession();
  const [failed, setFailed] = useState(false);
  const f = { kind, value }, on = Boolean(me.data?.follows.some((x) => same(x, f)));
  const hint = failed ? "Didn’t save, try again" : on ? `Following ${name}` : `Follow ${name}`;
  return (
    <button type="button" className={icon ? "heart" : "heart quiet"} aria-pressed={on} aria-label={`Follow ${name}`} title={hint}
      onClick={() => {
        if (!me.data) return signInHere();
        feel.press();
        setFailed(false);
        follow(f, !on).catch(() => setFailed(true));
      }}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.6 3.6 10.3a3.9 3.9 0 0 1 5.5-5.5l.9.9.9-.9a3.9 3.9 0 0 1 5.5 5.5Z" /></svg>
      {!icon && (failed ? hint : on && text === "Follow" ? "Following" : text)}
      <span className="sr" role="status">{failed ? "Following didn’t save." : ""}</span>
    </button>
  );
}
