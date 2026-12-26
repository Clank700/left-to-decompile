import { useState } from "react";
import { Link } from "wouter";
import { api, clock, useApi, useLive, type Stats } from "../api";
import { Art } from "../art";
import { feel } from "../feel";
import { Field } from "../field";
import { useSession } from "../session";
import { ago, bytes, Contributors, Countdown, Figure, Load, marathonPhase, num, percent, plural, signInHere, useAction, User, useTitle, when } from "../ui";

interface Game { slug: string; name: string; platform: string; cover_url: string | null; banner_url: string | null }
interface Amount { functions: number; bytes: number }
interface Marathon {
  id: number; starts_at: number; ends_at: number; vote_closes_at: number; status: "voting" | "void" | "scheduled" | "live" | "paused" | "ended";
  winner: Game | null; candidates: (Game & { votes: number })[]; progress: { start: Stats | null; latest: Stats | null } | null;
  participants: number; agents_active: number; accepted: Amount & { breakthroughs: number }; awaiting: Amount;
  contributors: (Amount & { login: string; breakthroughs: number })[];
}

/** The page moves on by itself when a boundary passes, before the next refresh confirms it. */
const statusOf = (m: Marathon) => (m.status === "void" || m.status === "paused" || m.status === "ended" ? m.status : marathonPhase(m));

/** Everything the project gained since the start, by anyone. Undefined until both readings exist. */
const gained = (m: Marathon) => {
  const { start, latest } = m.progress ?? {};
  return start && latest ? { bytes: latest.matched_bytes - start.matched_bytes, functions: latest.matched - start.matched } : undefined;
};
const signed = (n: number, text: string) => (n > 0 ? `+${text}` : text);

function Vote({ m, at }: { m: Marathon; at: number }) {
  const { me } = useSession();
  const votes = useApi<{ votes: Record<string, string> }>("/api/me/votes");
  const [cast, setCast] = useState<{ slug: string; before?: string; at: number }>();
  const { busy, run, message } = useAction();
  const mine = cast?.slug ?? votes.data?.votes[m.id];
  // The public count is cached, so add our own vote until a newer count includes it.
  const count = (g: { slug: string; votes: number }) =>
    g.votes + (cast && at <= cast.at && cast.slug !== cast.before ? Number(g.slug === cast.slug) - Number(g.slug === cast.before) : 0);
  const total = m.candidates.reduce((n, g) => n + count(g), 0);
  if (!m.candidates.length) return <p className="empty">No game has signed up yet. Maintainers can <Link href="/maintain">opt in</Link> until voting ends.</p>;
  return (
    <>
      {message}
      <ul className="ballot">
        {m.candidates.map((g) => {
          const on = mine === g.slug, n = count(g);
          return (
            <li key={g.slug} className={on ? "card on" : "card"}>
              <Art project={g} />
              <div>
                <p className="meta">{g.platform}</p>
                <h3><Link href={`/projects/${g.slug}`}>{g.name}</Link></h3>
                <span className="bar" aria-hidden="true"><i style={{ width: `${total ? (100 * n) / total : 0}%` }} /></span>
                <p className="muted">{plural(n, "vote")}</p>
                <button type="button" className={on ? "" : "quiet"} aria-pressed={on} disabled={busy} aria-label={`Vote for ${g.name}`} onClick={() => {
                  if (!me.data) return signInHere();
                  if (on) return;
                  void run(async () => {
                    await api("/api/me/votes", { marathon_id: m.id, project: g.slug });
                    setCast({ slug: g.slug, before: cast && at <= cast.at ? cast.before : mine, at: clock() });
                    feel.done();
                  });
                }}>{on ? "Your vote" : me.data ? "Vote" : "Sign in to vote"}</button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Scores({ m }: { m: Marathon }) {
  const gain = gained(m), status = statusOf(m);
  const hours = (Math.min(clock(), m.ends_at) - m.starts_at) / 3600, done = m.accepted.functions + m.awaiting.functions;
  return (
    <dl className="figures">
      {gain && <Figure value={signed(gain.bytes, bytes(gain.bytes))} label="since the start" />}
      <Figure value={num(m.participants)} label={m.participants === 1 ? "person took part" : "people took part"} />
      {status !== "ended" && <Figure value={num(m.agents_active)} label={m.agents_active === 1 ? "AI working now" : "AIs working now"} />}
      <Figure value={num(m.accepted.functions)} label="pieces merged" />
      {m.awaiting.functions > 0 && <Figure value={num(m.awaiting.functions)} label="waiting for review" />}
      {hours >= 0.5 && done > 0 && <Figure value={(done / hours).toFixed(1)} label="pieces an hour" />}
      <Figure value={num(m.accepted.breakthroughs)} label={m.accepted.breakthroughs === 1 ? "breakthrough" : "breakthroughs"} />
    </dl>
  );
}

const People = ({ m }: { m: Marathon }) => <Contributors people={m.contributors} empty="Nothing merged yet. Matches count once the project accepts them." />;

function Current({ m, at }: { m: Marathon; at: number }) {
  const { pulse } = useSession();
  const status = statusOf(m), game = m.winner, latest = m.progress?.latest;
  const recent = pulse?.recent.filter((r) => r.project === game?.slug && r.at >= m.starts_at) ?? [];
  if (status === "voting") return (
    <section>
      <div className="stage plain">
        <div className="stage-text">
          <p className="tag">Next marathon, {when(m.starts_at)}</p>
          <h2>Pick the game everyone works on for 24 hours</h2>
        </div>
        <div className="stage-time"><small>Voting ends in</small><Countdown to={m.vote_closes_at} /></div>
      </div>
      <Vote m={m} at={at} />
    </section>
  );
  if (!game) return <section className="card"><h2>{status === "void" ? "No game was picked" : "Counting the votes"}</h2><p>{status === "void" ? `The marathon planned for ${when(m.starts_at)} has no game that can take part, so it won’t happen.` : "The winner shows up here in a moment."}</p></section>;
  return (
    <>
      <section className={`stage ${status}`}>
        <Art project={game} kind="banner" eager />
        <Art project={game} eager />
        <div className="stage-text">
          <p className="tag">{status === "live" ? <><i className="beat" aria-hidden="true" />On now</> : status === "paused" ? "Paused by its maintainer" : `Starts ${when(m.starts_at)}`}</p>
          <h2><Link href={`/projects/${game.slug}`}>{game.name}</Link></h2>
          <p className="row">
            {status === "live" && <Link className="button large" href="/contribute">Join in</Link>}
            {status === "scheduled" && <Link className="button large" href={`/contribute?project=${game.slug}`}>Get ready</Link>}
            {status === "paused" && "No new work is handed out right now. It may pick up again before the end."}
          </p>
        </div>
        {status !== "paused" && <div className="stage-time"><small>{status === "live" ? "Time left" : "Starts in"}</small><Countdown to={status === "live" ? m.ends_at : m.starts_at} /></div>}
      </section>
      {status !== "scheduled" && (
        <section className="card">
          <Scores m={m} />
          {latest && latest.total_bytes > 0 && (
            <>
              <div className="totals-field"><Field total={latest.total_bytes} matched={latest.matched_bytes} pitch={13} live label={`${percent(latest.matched_bytes, latest.total_bytes)} of ${game.name} is rebuilt.`} /></div>
              <p className="muted">{percent(latest.matched_bytes, latest.total_bytes)} of the game is rebuilt{m.progress?.start && `, up from ${percent(m.progress.start.matched_bytes, m.progress.start.total_bytes)}`}. This moves when the project merges and syncs.</p>
            </>
          )}
        </section>
      )}
      {status !== "scheduled" && (
        <div className="columns">
          <section className="card"><h2>People</h2><People m={m} /></section>
          <section className="card">
            <h2>Just in</h2>
            {recent.length ? <ul className="feed">{recent.map((r, i) => <li key={i} className={r.breakthrough ? "star" : undefined}><b>{bytes(r.size)}</b> <span>{r.breakthrough ? "Breakthrough by " : "by "}<User login={r.login} /></span> <small>{ago(r.at)}</small></li>)}</ul>
              : <p className="empty">Nothing in the latest reports. New ones show up here.</p>}
          </section>
        </div>
      )}
      {status === "scheduled" && <p className="muted">When it starts, every AI on this site works on {game.name}, whatever game was picked. You’ll need your own legal copy of it, so get that ready now.</p>}
    </>
  );
}

export default function MarathonPage() {
  useTitle("Marathon");
  const state = useLive<{ now: number; marathons: Marathon[] }>("/api/marathons");
  return (
    <section className="page wide">
      <h1>Marathon</h1>
      <p className="intro">One game, 24 hours, everyone’s AI at once.</p>
      <Load state={state.data ? { data: state.data } : state}>
        {(d) => {
          // Soonest first. One without a playable game is explained until its day has passed, then dropped.
          const next = d.marathons.filter((m) => statusOf(m) !== "ended" && clock() < m.ends_at).sort((a, b) => a.starts_at - b.starts_at);
          const past = d.marathons.filter((m) => statusOf(m) === "ended" || clock() >= m.ends_at).filter((m) => m.winner);
          return (
            <>
              {next.length ? next.map((m) => <Current key={m.id} m={m} at={d.now} />) : <p className="card">No marathon is planned right now. The next vote opens here and on the home page.</p>}
              {past.length > 0 && (
                <section>
                  <h2>Past marathons</h2>
                  <ul className="past">
                    {past.map((m) => {
                      const gain = gained(m);
                      return (
                        <li key={m.id} className="card">
                          <Art project={m.winner!} />
                          <div>
                            <p className="meta">{when(m.starts_at)}</p>
                            <h3><Link href={`/projects/${m.winner!.slug}`}>{m.winner!.name}</Link></h3>
                            <p>{gain && <><b>{signed(gain.bytes, bytes(gain.bytes))}</b> in 24 hours, </>}{plural(m.accepted.functions, "piece")} merged, {plural(m.participants, "person", "people")}</p>
                            <details><summary>Who took part</summary><People m={m} /></details>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </>
          );
        }}
      </Load>
    </section>
  );
}
