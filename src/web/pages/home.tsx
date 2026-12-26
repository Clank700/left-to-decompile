import { useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { useApi, type Listed } from "../api";
import { bytes, Load, useCount, useTitle } from "../ui";
import { Boards } from "./projects";

/** Each letter starts as the ASCII byte it is stored as, then resolves. */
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

function Headline({ projects, failed }: { projects?: Listed[]; failed: boolean }) {
  const totals = (projects ?? []).reduce(
    (t, { stats: s }) => (s ? { all: t.all + s.total_bytes, left: t.left + s.total_bytes - s.matched_bytes } : t),
    { all: 0, left: 0 },
  );
  const known = projects !== undefined && totals.all > 0;
  return (
    <h1 className={known || !(failed || projects) ? undefined : "long"}>
      {known && totals.left > 0 ? <><Counting {...totals} /> <i>left</i></> : known ? "Nothing left" : failed || projects ? <>Finish what’s <i>left</i></> : <span className="wait"><i>left</i></span>}
      <br /><Decode text="to decompile." />
    </h1>
  );
}

/** Counts down from every byte to the ones still unmatched. */
function Counting({ all, left }: { all: number; left: number }) {
  const n = useCount(all, left);
  return <><span className="sr">{bytes(left)}</span><span aria-hidden="true">{bytes(n)}</span></>;
}

/** Real output of clang 22 -O2 for ARM Thumb (thumbv4t). Every one ends in `bx lr`, 70 47. */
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
  const go = (n: number) => { setRound(n); setPick(undefined); };
  return (
    <section className="matching" id="matching">
      <div className="inner">
        <div>
          <h2>Match the bytes</h2>
          <p>All that survives of this function is four bytes. Which line of C compiles back to exactly those?</p>
          <pre className="source"><code>{r.sig} {"{"}{"\n"}  return {pick === undefined ? <mark>?</mark> : <mark>{r.tries[pick]![0]}</mark>};{"\n"}{"}"}</code></pre>
          <div className="tries" role="group" aria-label="Your answer">
            {r.tries.map(([code], i) => <button key={code} type="button" aria-pressed={i === pick} onClick={() => setPick(i)}>{code}</button>)}
          </div>
        </div>
        <div className="compare">
          <p>Original</p>
          <ol className="bytes">{target.map((b, i) => <li key={`${round}-${i}`}>{b}</li>)}</ol>
          <p>Yours</p>
          <ol className="bytes">{target.map((t, i) => <li key={`${round}-${pick}-${i}`} className={!mine ? "blank" : mine[i] === t ? "hit" : "miss"} style={{ animationDelay: `${i * 90}ms` }}>{mine?.[i] ?? <span className="sr">empty</span>}</li>)}</ol>
          <p className="verdict" role="status">
            {!mine ? "Pick a line to compile it." : won ? (last ? "Matched. That’s decompilation." : "Matched. All four bytes.") : `${hits} of 4 bytes match. Not yet.`}
          </p>
          {won && (last ? <button type="button" className="quiet" onClick={() => go(0)}>Play again</button> : <button type="button" onClick={() => go(round + 1)}>Next function</button>)}
        </div>
        <p className="after">Real functions run to hundreds of bytes and take many tries. That part you hand to your AI agent. <small>These bytes are real clang output for ARM Thumb.</small></p>
      </div>
    </section>
  );
}

export function Home() {
  useTitle();
  const projects = useApi<{ projects: Listed[] }>("/api/projects");
  const failed = new URLSearchParams(location.search).get("signin") === "failed";
  return (
    <>
      {failed && <p className="notice bad" role="alert">Sign-in didn’t finish. <a href="/auth/login">Try again</a></p>}
      <section className="hero">
        <Headline projects={projects.data?.projects} failed={Boolean(projects.error)} />
        <div>
          <p>Old games often outlive their source code. Decompilation projects write it again, one function at a time, until it compiles to the same bytes. Your AI coding agent can help.</p>
          <p className="row"><Link className="button large" href="/contribute">Start contributing</Link><a href="#matching">Try matching a function</a></p>
        </div>
      </section>
      <section className="projects" aria-label="Projects">
        <Load state={projects}>{(d) => <Boards projects={d.projects} />}</Load>
      </section>
      <Matching />
      <section className="steps">
        <h2>How to start</h2>
        <ol>
          <li><h3>Sign in with GitHub</h3><p>We ask for no permissions beyond your public profile.</p></li>
          <li><h3>Copy one instruction</h3><p>Paste it into Claude Code, Codex or any terminal agent. It runs on your machine, on your own plan.</p></li>
          <li><h3>Your agent opens a pull request</h3><p>You get credit when the maintainer merges it.</p></li>
        </ol>
        <p className="row"><Link className="button large" href="/contribute">Start contributing</Link><Link href="/maintain">Add your own project</Link></p>
      </section>
    </>
  );
}
