import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { useApi, type Listed } from "../api";
import { feel } from "../feel";
import { Field } from "../field";
import { bytes, Load, useCount, useTitle } from "../ui";
import { Cards } from "./projects";
import type { Overview } from "./stats";

/** Each letter starts as the ASCII byte it is stored as, then resolves. Hovering shows it again. */
function Decode({ text, from = 0 }: { text: string; from?: number }) {
  return (
    <>
      <span className="sr">{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((word, w, all) => {
          const before = from + all.slice(0, w).join(" ").length + (w ? 1 : 0);
          return (
            <span key={w}>{w > 0 && " "}
              <span className="word">
                {[...word].map((c, i) => (
                  <span key={i} className="byte" data-hex={c.charCodeAt(0).toString(16)} style={{ "--d": `${250 + (before + i) * 65}ms` } as CSSProperties}><span>{c}</span></span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
}

/** Counts down from every byte to the ones still unmatched. */
function Counting({ all, left }: { all: number; left: number }) {
  const n = useCount(all, left, 1500);
  return <><span className="sr">{bytes(left)}</span><span className="count" aria-hidden="true">{bytes(n)}</span></>;
}

function Hero({ projects }: { projects?: Listed[] }) {
  const stats = useApi<Overview>("/api/stats");
  const [scale, setScale] = useState(1);
  const t = (projects ?? []).reduce(
    (t, { stats: s }) => (s ? { all: t.all + s.total_bytes, matched: t.matched + s.matched_bytes } : t),
    { all: 0, matched: 0 },
  );
  const left = t.all - t.matched, ltd = Math.min(t.matched, stats.data?.ltd.bytes ?? 0);
  return (
    <section className="hero">
      <div className="pitch">
        <h1>Help save old games, <Decode text="byte by byte" /></h1>
        <p>A game’s original code is often lost. Volunteers rebuild it, one small piece at a time, and your AI assistant can do some of that work for you. You don’t need to be a programmer.</p>
        <p className="row"><Link className="button large" href="/contribute">Start helping</Link><a className="button large quiet" href="#matching">Play with it first</a></p>
      </div>
      <figure className="hero-field">
        <Field total={t.all} matched={t.matched} ltd={ltd} pitch={15} exact rise live onScale={setScale}
          label={t.all ? `${bytes(t.matched)} rebuilt, ${bytes(left)} left${ltd ? `, ${bytes(ltd)} rebuilt through this site` : ""}.` : "Progress is loading."} />
        <figcaption>
          <p className="remaining">{t.all > 0 && (left ? <><Counting all={t.all} left={left} /> left to decompile</> : "Nothing left to decompile")}</p>
          {t.all > 0 && (
            <p>
              <span className="k matched">Rebuilt</span>
              {ltd > 0 && <span className="k ltd">Rebuilt through this site</span>}
              <span className="k left">Still missing</span>
              <span>1 square is {bytes(scale < 1024 ? Math.max(1, Math.round(scale)) : scale)}</span>
            </p>
          )}
        </figcaption>
      </figure>
    </section>
  );
}

/** Real output of clang 22 -O2 for ARM Thumb-2 (thumbv7m). Every one ends in `bx lr`, 70 47. */
const ROUNDS = [
  { sig: "int f(int a, int b)", answer: 1, tries: [["a - b", "40 1a 70 47"], ["a + b", "08 44 70 47"], ["a ^ b", "48 40 70 47"]] },
  { sig: "int f(int a)", answer: 2, tries: [["a + 8", "08 30 70 47"], ["a * 4", "80 00 70 47"], ["a * 8", "c0 00 70 47"]] },
  { sig: "int f(int *p)", answer: 1, tries: [["p[0]", "00 68 70 47"], ["p[1]", "40 68 70 47"], ["p[2]", "80 68 70 47"]] },
] as const;

function Matching() {
  const [round, setRound] = useState(0);
  const [pick, setPick] = useState<number>();
  const r = ROUNDS[round]!;
  const target = r.tries[r.answer]![1].split(" ");
  const mine = pick === undefined ? undefined : r.tries[pick]![1].split(" ");
  const hits = mine?.filter((b, i) => b === target[i]).length ?? 0;
  const won = pick === r.answer, last = round === ROUNDS.length - 1;
  const go = (n: number) => { setRound(n); setPick(undefined); feel.press(); };
  const choose = (i: number) => {
    setPick(i);
    feel.land(r.tries[i]![1].split(" ").map((b, k) => b === target[k]));
    if (i === r.answer) feel.done();
  };
  return (
    <section className="band matching" id="matching">
      <div className="card inner">
        <div>
          <h2>Try it yourself</h2>
          <p>Four numbers are all that’s left of this tiny piece of a program. One of these three lines turns back into exactly those numbers. Guess which!</p>
          <pre className="source"><code>{r.sig} {"{"}{"\n"}  return {pick === undefined ? <mark>?</mark> : <mark>{r.tries[pick]![0]}</mark>};{"\n"}{"}"}</code></pre>
          <div className="tries" role="group" aria-label="Your guess">
            {r.tries.map(([code], i) => <button key={code} type="button" aria-pressed={i === pick} onClick={() => choose(i)}>{code}</button>)}
          </div>
          <p className="after">Real pieces are longer and can take hundreds of guesses. That’s the part your AI does for you.</p>
        </div>
        <div className="compare">
          <p>What’s left<span>{round + 1} of {ROUNDS.length}</span></p>
          <ol className="bytes">{target.map((b, i) => <li key={`${round}-${i}`}>{b}</li>)}</ol>
          <p>Your guess becomes</p>
          <ol className={won ? "bytes won" : "bytes"}>{target.map((t, i) => <li key={`${round}-${pick}-${i}`} className={!mine ? "blank" : mine[i] === t ? "hit" : "miss"} style={{ "--d": `${i * 90}ms` } as CSSProperties}>{mine?.[i] ?? <span className="sr">empty</span>}</li>)}</ol>
          <p className="verdict" role="status">
            {!mine ? "No wrong answers here, just try one." : won ? (last ? "That’s it. You just decompiled three functions." : "Perfect match!") : `${hits} of 4 match. So close, try another.`}
          </p>
          <div className="row">
            {won && !last && <button type="button" onClick={() => go(round + 1)}>Next one</button>}
            {won && last && <><Link className="button" href="/contribute">Let your AI do the next one</Link><button type="button" className="quiet" onClick={() => go(0)}>Play again</button></>}
          </div>
        </div>
      </div>
    </section>
  );
}

const QUESTIONS: [string, ReactNode][] = [
  ["What does “decompile” mean?", "A game is sold as long lists of numbers that a console can run, not as the code people wrote. Decompiling means writing that code again. When the new code turns into exactly the same numbers, we know it is right."],
  ["Do I have to understand any code?", "No. Your AI writes it, a computer checks it, and the people who run each project have the final say. You paste one instruction and answer your AI’s questions."],
  ["What do I need?", <>A computer, a free GitHub account and an AI that can work in a terminal, such as Claude Code or Codex. If a tool is missing, ask the AI to help you install it. <Link href="/contribute">See the list</Link></>],
  ["What does it cost?", "This site is free. Your AI runs on the plan you already have, and you decide how much it does before it stops."],
  ["Is it safe for my computer?", "Your AI will run project code written by other people. Our instruction tells it to ask you before the first build and to keep your personal files out of reach. If you want to be extra careful, use a separate user account."],
  ["Is it legal?", "We only list projects that are original, openly licensed or authorised, and a person checks that first. We never host or hand out games."],
];

export function Home() {
  useTitle();
  const projects = useApi<{ projects: Listed[] }>("/api/projects");
  const failed = new URLSearchParams(location.search).get("signin") === "failed";
  return (
    <>
      {failed && <p className="notice bad" role="alert">Sign-in didn’t finish. <a href="/auth/login">Try again</a></p>}
      <Hero projects={projects.data?.projects} />
      <section className="band">
        <div className="band-head"><h2>Projects that need you</h2><Link href="/projects">All projects</Link></div>
        <Load state={projects}>{(d) => <Cards projects={d.projects} />}</Load>
      </section>
      <Matching />
      <section className="band steps">
        <h2>Helping takes three steps</h2>
        <ol>
          <li><h3>Sign in with GitHub</h3><p>It’s free, and we only see your public profile.</p></li>
          <li><h3>Copy one message</h3><p>Paste it to your AI. It works on your computer and tells you how it’s going.</p></li>
          <li><h3>Get the credit</h3><p>Your AI sends its work to the project. Once it’s accepted, your name is on it.</p></li>
        </ol>
        <p className="row"><Link className="button large" href="/contribute">Start helping</Link></p>
      </section>
      <section className="band questions">
        <h2>Good questions</h2>
        <div>{QUESTIONS.map(([q, a]) => <details key={q} name="questions"><summary>{q}</summary><p>{a}</p></details>)}</div>
        <p>Run a decompilation project? <Link href="/maintain">Bring it here</Link></p>
      </section>
    </>
  );
}
