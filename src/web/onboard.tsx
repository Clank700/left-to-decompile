import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, useApi, type Meta } from "./api";
import { Copy, GitHub, Mail, Readable, Segmented, useAction } from "./ui";
import template from "../../integration/ONBOARDING.md?raw";

/* Everything a maintainer needs to get a repository onto the site. */

interface Repo { name: string; description: string | null; topics: string[]; fork: boolean }
export interface Fresh { slug: string; repo_full_name: string; default_branch: string; target: string; status: string; last_revision: string | null }
interface Check {
  status: string; synced: boolean; merged: boolean; pull: number | null; problem: "slug" | "target" | null;
  run: { id: number; status: string; conclusion: string | null } | null;
}

/* Known values, so nobody has to guess how to write them. "Other" always stays open. */
const ARCH: Record<string, string[]> = {
  "Common in consoles": ["MIPS", "PowerPC", "ARM", "ARM64", "SuperH", "x86", "x86-64"],
  "Older processors": ["6502", "65816", "Z80", "SM83 (Game Boy)", "Motorola 68000", "HuC6280", "V810", "Cell", "V30MZ", "TLCS-900/H"],
};
const COMPILER: Record<string, string[]> = {
  "Nintendo 64": ["IDO 5.3", "IDO 7.1", "GCC 2.7.2 (KMC)", "GCC 2.7.2 (SN64)", "EGCS 1.1.2"],
  "GameCube and Wii": ["Metrowerks CodeWarrior (GameCube)", "Metrowerks CodeWarrior (Wii)", "SN Systems ProDG"],
  "Game Boy Advance, DS, 3DS, Switch": ["agbcc", "ARM SDT / ADS", "Metrowerks CodeWarrior (mwccarm)", "ARM RVCT (armcc)", "Clang"],
  PlayStation: ["PsyQ GCC 2.6.x", "PsyQ GCC 2.7.2", "PsyQ GCC 2.8.x", "PsyQ GCC 2.95.2", "ee-gcc 2.9", "ee-gcc 2.95 / 2.96", "ee-gcc 3.x", "Metrowerks CodeWarrior (PS2)", "Metrowerks CodeWarrior (PSP)", "psp-gcc"],
  Sega: ["Hitachi SHC", "GCC for SuperH"],
  Computers: ["Microsoft Visual C++ 4.x", "Microsoft Visual C++ 5.0", "Microsoft Visual C++ 6.0", "Microsoft Visual C++ 7.x", "Microsoft Visual C++ 8 or newer", "Watcom C/C++", "Borland C++", "Turbo C", "DJGPP", "GCC"],
  "Not compiled": ["Hand-written assembly"],
};
const TARGET: Record<string, string[]> = { "One version only": ["main"], Region: ["us", "eu", "jp", "kr", "cn"] };
const CPU: Record<string, string> = {
  "Nintendo 64": "MIPS", PlayStation: "MIPS", "PlayStation 2": "MIPS", "PlayStation Portable": "MIPS", GameCube: "PowerPC", Wii: "PowerPC", "Wii U": "PowerPC", "Xbox 360": "PowerPC",
  "PlayStation 3": "Cell", "Game Boy Advance": "ARM", "Nintendo DS": "ARM", "Nintendo 3DS": "ARM", "PlayStation Vita": "ARM", "Nintendo Switch": "ARM64", "Nintendo Switch 2": "ARM64",
  Dreamcast: "SuperH", "Sega Saturn": "SuperH", "Sega 32X": "SuperH", Xbox: "x86", DOS: "x86", NES: "6502", "Super Nintendo": "65816", "Game Boy": "SM83 (Game Boy)", "Game Boy Color": "SM83 (Game Boy)",
  "Mega Drive / Genesis": "Motorola 68000", "Sega CD": "Motorola 68000", "Neo Geo": "Motorola 68000", Amiga: "Motorola 68000", "Atari ST": "Motorola 68000", "Master System": "Z80", "Game Gear": "Z80",
  "ZX Spectrum": "Z80", MSX: "Z80", "Virtual Boy": "V810", "PC Engine / TurboGrafx-16": "HuC6280",
};
/** Only used to prefill the form, which the maintainer then checks. */
const HINTS: [RegExp, string][] = [
  [/\bn64\b|nintendo-?64/, "Nintendo 64"], [/\bgba\b|game-?boy-?advance/, "Game Boy Advance"], [/\bgbc\b|game-?boy-?color/, "Game Boy Color"], [/\b(gcn|ngc|gamecube)\b/, "GameCube"],
  [/\bwii-?u\b/, "Wii U"], [/\bwii\b/, "Wii"], [/\b3ds\b/, "Nintendo 3DS"], [/\b(nds|nintendo-?ds)\b/, "Nintendo DS"], [/\bnintendo-?switch\b/, "Nintendo Switch"], [/\bsnes\b/, "Super Nintendo"],
  [/\b(ps2|playstation-?2)\b/, "PlayStation 2"], [/\bpsp\b/, "PlayStation Portable"], [/\b(ps1|psx|playstation)\b/, "PlayStation"], [/\bdreamcast\b/, "Dreamcast"], [/\bsaturn\b/, "Sega Saturn"],
  [/\bxbox-?360\b/, "Xbox 360"], [/\bxbox\b/, "Xbox"], [/\bgame-?boy\b/, "Game Boy"], [/\bnes\b/, "NES"], [/\bdos\b/, "DOS"],
];

const BASES: [string, string, string][] = [
  ["community", "A community decompilation", "Volunteers rebuild an existing game without the rights holder’s permission. This site only coordinates, and says so on the project page."],
  ["authorized", "Authorised by the rights holder", "Whoever owns the game agreed to this."],
  ["open_licensed", "Openly licensed", "The original program is under an open licence."],
  ["original", "My own work", "You made the original program."],
];

/** A list with every usual answer, and room to type when it is not there. */
function Choose({ label, options, value, set, hint, disabled }: { label: string; options: Record<string, readonly string[]>; value: string; set: (v: string) => void; hint?: string; disabled?: boolean }) {
  const [typing, type] = useState(false);
  const own = typing || (value !== "" && !Object.values(options).flat().includes(value));
  return (
    <div className="choose">
      <label>{label}
        <select required disabled={disabled} value={own ? "\0" : value} onChange={(e) => { const other = e.target.value === "\0"; type(other); set(other ? "" : e.target.value); }}>
          <option value="" disabled>Choose one</option>
          {Object.entries(options).map(([group, names]) => <optgroup key={group} label={group}>{names.map((n) => <option key={n}>{n}</option>)}</optgroup>)}
          {hint && <option value={"\0"}>Something else</option>}
        </select>
      </label>
      {own && <input aria-label={`${label}, typed`} placeholder={hint} required maxLength={40} autoComplete="off" autoFocus={typing} value={value} onChange={(e) => set(e.target.value)} />}
    </div>
  );
}

const clean = (s: string, max: number) => s.replace(/[<>\r\n]/g, " ").trim().slice(0, max);
const toSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 40).replace(/-+$/, "");
const toName = (repo: string) => clean(repo.split("/")[1]!.replace(/[-_. ]?(decomp(ilation)?|disasm(bly)?)$/i, "").split(/[-_. ]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "), 60);

const EMPTY = { repo: "", name: "", slug: "", summary: "", target: "main", platform: "", arch: "", compiler: "", basis: "" };

export function Register({ meta, reload }: { meta?: Meta; reload: () => Promise<void> }) {
  const { busy, run, message } = useAction();
  const repos = useApi<{ repos: Repo[] }>("/api/maintain/repos");
  const [v, setAll] = useState(EMPTY);
  const [typing, type] = useState(false);
  const set = (part: Partial<typeof EMPTY>) => setAll((now) => ({ ...now, ...part }));
  const list = repos.data?.repos ?? [], own = typing || Boolean(repos.error) || (repos.data && !list.length);
  const platform = (name: string) => set({ platform: name, ...(CPU[name] && { arch: CPU[name] }) });
  const choose = (repo: string, r?: Repo) => {
    const words = r ? `${repo} ${r.topics.join(" ")} ${r.description ?? ""}`.toLowerCase().replace(/_/g, "-") : "";
    const guess = HINTS.find(([test]) => test.test(words))?.[1] ?? "";
    setAll((now) => ({ ...now, repo, name: toName(repo), slug: toSlug(toName(repo)), summary: clean(r?.description ?? "", 280), platform: guess, arch: CPU[guess] ?? "" }));
  };

  return (
    <form className="register" onSubmit={(e) => {
      e.preventDefault();
      void run(async () => { await api("/api/maintain/projects", { ...v, accept_terms: meta!.terms.version }); await reload(); });
    }}>
      <fieldset>
        <legend>1. Your repository</legend>
        {!repos.data && !repos.error ? <p className="muted" role="status">Asking GitHub which public repositories you run</p> : (
          <>
            {!own && (
              <label>Pick it from the list
                <select required value={v.repo} onChange={(e) => (e.target.value === "\0" ? (type(true), setAll(EMPTY)) : choose(e.target.value, list.find((r) => r.name === e.target.value)))}>
                  <option value="" disabled>Choose one</option>
                  {list.map((r) => <option key={r.name} value={r.name}>{r.name}{r.fork ? " (fork)" : ""}</option>)}
                  <option value={"\0"}>It’s not in this list</option>
                </select>
              </label>
            )}
            {own && (
              <label>{list.length ? "Type its name" : "Type the repository’s name"}
                <input required placeholder="owner/project" pattern="(https://github\.com/)?[A-Za-z0-9\-]{1,39}/[A-Za-z0-9._\-]{1,100}/?" autoCapitalize="none" autoComplete="off" spellCheck={false} value={v.repo}
                  onChange={(e) => set({ repo: e.target.value.trim() })}
                  onBlur={() => { const repo = v.repo.replace(/^https:\/\/github\.com\//, "").replace(/\/$|\.git$/g, ""); if (/^[^/]+\/[^/]+$/.test(repo)) { if (v.name) set({ repo }); else choose(repo); } }} />
              </label>
            )}
            <p className="muted">{repos.error ? `GitHub didn’t give us your list (${repos.error}), so please type it. ` : repos.data && !list.length ? "GitHub shows no public repository that you administer. " : ""}It must be public, and you must be an administrator of it on GitHub.{own && list.length > 0 && <> <button type="button" className="link" onClick={() => { type(false); setAll(EMPTY); }}>Back to the list</button></>}</p>
          </>
        )}
      </fieldset>

      {v.name || v.slug || (own && v.repo) ? (
        <>
          <fieldset>
            <legend>2. How it appears here</legend>
            <p className="muted">Filled in from your repository. Change whatever is wrong.</p>
            <div className="fields">
              <label>Name<input required maxLength={60} autoComplete="off" value={v.name} onChange={(e) => set({ name: e.target.value })} /></label>
              <label>Address on this site<input required pattern="[a-z0-9][a-z0-9\-]{1,39}" title="Small letters, numbers and dashes" autoCapitalize="none" autoComplete="off" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} /><small className="muted">/projects/{v.slug || "…"}</small></label>
            </div>
            <label className="full-row">One sentence about it<input required maxLength={280} autoComplete="off" value={v.summary} onChange={(e) => set({ summary: e.target.value })} /></label>
          </fieldset>
          <fieldset>
            <legend>3. What it’s built for</legend>
            <div className="fields">
              <Choose label="Platform" options={meta?.platforms ?? {}} value={v.platform} set={platform} disabled={!meta} />
              <Choose label="Processor" options={ARCH} value={v.arch} set={(arch) => set({ arch })} hint="Its name" />
              <Choose label="Compiler" options={COMPILER} value={v.compiler} set={(compiler) => set({ compiler })} hint="Name and version" />
              <Choose label="Game version you rebuild" options={TARGET} value={v.target} set={(target) => set({ target: target.replace(/[^A-Za-z0-9._-]/g, "-") })} hint="For example us-1.1" />
            </div>
          </fieldset>
          <fieldset>
            <legend>4. What kind of project is it?</legend>
            <div className="bases">
              {BASES.map(([value, name, note]) => (
                <label key={value} className={v.basis === value ? "pick on" : "pick"}>
                  <input type="radio" name="basis" required checked={v.basis === value} onChange={() => set({ basis: value })} />
                  <span><b>{name}</b><small>{note}</small></span>
                </label>
              ))}
            </div>
            <p className="muted">Visitors see your answer. A person checks it before the project is listed.</p>
          </fieldset>
          <fieldset className="policy">
            <legend>Contributions here are made with AI</legend>
            {meta ? <p>{meta.terms.text}</p> : <p className="muted">Loading the policy</p>}
            <label className="check"><input type="checkbox" required disabled={!meta} /><span>I accept this. I run this repository, and it holds no game files, ripped assets or leaked source code.</span></label>
          </fieldset>
          {message}
          <button className="large" disabled={busy || !meta}>{busy ? "Adding" : "Add my project"}</button>
        </>
      ) : null}
    </form>
  );
}

const RULES: [string, string][] = [
  ["One pull request per person, growing with every match", "Put everything from one run into one pull request, and push each match to it as soon as it is found."],
  ["At most 10 functions in one pull request", "At most 10 functions per pull request. When one is full, start the next."],
  ["One pull request per function", "Open a separate pull request for every function."],
  ["No pushing by AI, a person opens each pull request", "Agents must not push or open pull requests. They prepare the change locally and the contributor opens the pull request."],
];

export const prompt = (p: { slug: string; repo_full_name: string; default_branch: string; target: string }, rule = 0) => {
  const values: Record<string, string> = { REPO: p.repo_full_name, BRANCH: p.default_branch, SERVER: location.origin, SLUG: p.slug, TARGET: p.target, PR_RULE: RULES[rule]![1] };
  return template.trim().replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]!);
};

const KIT: [string, string, string][] = [
  [".ltd/manifest.toml", "manifest.toml", "Says which project this is and where your progress report lies."],
  [".ltd/export.py", "export.py", "Reads that report and sends the numbers below. One file of plain Python, nothing to install."],
  [".ltd/AGENT.md", "AGENT.md", "Tells volunteers’ AIs how your project builds and what a good pull request looks like."],
  [".github/workflows/ltd.yml", "ltd.yml", "Runs the two steps after each merge, so progress stays current. Only when your build needs no game files."],
];

function KitFile({ path, file, why }: { path: string; file: string; why: string }) {
  const [text, set] = useState<string>();
  return (
    <li>
      <p><code>{path}</code>{why}</p>
      <details onToggle={(e) => { if (e.currentTarget.open && text === undefined) void fetch(`/integration/${file}`).then((r) => (r.ok ? r.text() : Promise.reject())).then(set, () => set("Couldn’t load this file. Try again later.")); }}>
        <summary>Read this file</summary>
        {text === undefined ? <p className="muted">Loading</p> : <Readable text={text} />}
      </details>
    </li>
  );
}

/** In plain words: what lands in the repository and what leaves it. */
export const Adds = () => (
  <div className="adds">
    <section>
      <h3>What gets added to your repository</h3>
      <p>At most four small files, in one pull request that you review. Your code and your build stay as they are.</p>
      <ul className="kit">{KIT.map(([path, file, why]) => <KitFile key={path} path={path} file={file} why={why} />)}</ul>
      <p>If your project has no objdiff setup yet, the pull request also adds an <code>objdiff.json</code>. That is what tells which functions already match.</p>
    </section>
    <section>
      <h3>What we receive</h3>
      <p>After each merge, for every function:</p>
      <dl className="facts">
        <dt><code>id</code></dt><dd>its name, scrambled (a hash)</dd>
        <dt><code>unit</code></dt><dd>the name of its source file, scrambled</dd>
        <dt><code>size</code></dt><dd>how many bytes it has</dd>
        <dt><code>matched</code></dt><dd>yes or no</dd>
        <dt><code>fingerprint</code></dt><dd>a hash that changes when the function changes</dd>
      </dl>
      <p>Plus the commit’s id and time, the game version, and from the manifest: series, marathon yes or no, and which pictures exist.</p>
      <p><b>Never:</b> code, assembly, function names, file names or game data. We can’t change your repository or merge anything.</p>
    </section>
  </div>
);

/** Asks again while someone waits here, and at once when they come back to the tab. Free-plan friendly: it gives up after an hour. */
function useCheck(p: Fresh, waiting: boolean, changed: () => Promise<void>) {
  const [state, set] = useState<{ data?: Check; error?: string }>({});
  const now = useRef({ p, changed });
  now.current = { p, changed };
  const [ask] = useState(() => async () => {
    try {
      const data = await api<Check>(`/api/maintain/projects/${now.current.p.slug}/setup`);
      set({ data });
      if (data.status !== now.current.p.status || data.synced !== Boolean(now.current.p.last_revision)) await now.current.changed();
    } catch (e) { set((s) => ({ data: s.data, error: (e as Error).message })); }
  });
  useEffect(() => {
    if (!waiting) return;
    let left = 120;
    void ask();
    const timer = setInterval(() => { if (!document.hidden && left-- > 0) void ask(); }, 30_000);
    const back = () => { if (!document.hidden) { left = 120; void ask(); } };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [waiting, ask]);
  return { ...state, ask };
}

const Step = ({ n, title, state, children }: { n: number; title: string; state: "done" | "doing" | "later"; children?: ReactNode }) => (
  <li className={state} aria-current={state === "doing" ? "step" : undefined}>
    <span className="n" aria-hidden="true">{state === "done" ? "✓" : n}</span>
    <div><h4>{title}{state === "done" && <span className="sr"> (done)</span>}</h4>{children}</div>
  </li>
);

/** The way onto the site, showing where the maintainer is without a reload. */
export function Checklist({ p, reload }: { p: Fresh; reload: () => Promise<void> }) {
  const [rule, setRule] = useState(0);
  const [token, setToken] = useState<string>();
  const [os, setOs] = useState<"win" | "unix">(/Windows/.test(navigator.userAgent) ? "win" : "unix");
  const { busy, run, message } = useAction();
  const synced = Boolean(p.last_revision), listed = p.status === "approved", pending = p.status === "pending";
  const { data: c, error, ask } = useCheck(p, !listed, reload);
  const merged = synced || Boolean(c?.merged), github = `https://github.com/${p.repo_full_name}`;
  const failed = c?.run?.status === "completed" && c.run.conclusion !== "success";

  const text = prompt(p, rule);
  const give = (
    <>
      <label>How should pull requests reach you?
        <select value={rule} onChange={(e) => setRule(Number(e.target.value))}>{RULES.map(([name], i) => <option key={name} value={i}>{name}</option>)}</select>
      </label>
      <p>Open your AI (Claude Code, Codex or similar) in your copy of <b>{p.repo_full_name}</b> and paste this. It contains no secret. This is all of it:</p>
      <Copy text={text} label="Copy the message" />
      <details><summary>What this adds, and what we receive</summary><Adds /></details>
    </>
  );
  const own = (
    <details>
      <summary>My build needs the game, so GitHub can’t run it</summary>
      <p>Then you send progress from your own computer, whenever you’ve merged something. Make a token, build your project’s report, and run this in your repository:</p>
      {token ? <><Segmented label="Your computer" options={[["win", "Windows"], ["unix", "Mac or Linux"]]} value={os} onChange={setOs} />
        <Copy text={os === "win" ? `$env:LTD_SYNC_TOKEN = "${token}"\npython .ltd/export.py` : `LTD_SYNC_TOKEN=${token} python3 .ltd/export.py`} secret={token} label="Copy the command" /></>
        : <button type="button" className="quiet" disabled={busy} onClick={() => void run(async () => setToken((await api<{ token: string }>(`/api/maintain/projects/${p.slug}/sync-token`, { label: "maintainer" })).token))}>Make a token</button>}
      {token && <p className="muted">Shown only now, works for 30 days, and can only send progress for this project. Needs Python 3.11 or newer.{os === "win" && " Paste it into PowerShell."}</p>}
    </details>
  );

  return (
    <div className="onboarding">
      {message}
      <ol className="setup">
        <Step n={1} title="Added to Left to Decompile" state="done" />
        <Step n={2} title={merged ? "The files are in your repository" : c?.pull ? "Review and merge the pull request" : "Let your AI prepare your repository"} state={merged ? "done" : "doing"}>
          {!merged && c?.pull && <><p>Your AI opened it. Read what it changes, then merge it on GitHub.</p><GitHub className="button" href={`${github}/pull/${c.pull}`}>Open pull request #{c.pull}</GitHub></>}
          {merged || c?.pull ? <details><summary>See the message for your AI again</summary><div className="again">{give}</div></details> : give}
          {!merged && !c?.pull && <p className="waiting" role="status">{c ? "Waiting for the pull request. This page notices it by itself." : error ?? "Looking at your repository"}</p>}
        </Step>
        <Step n={3} title="First progress report" state={synced ? "done" : merged ? "doing" : "later"}>
          {!synced && !merged && <p>Happens by itself after you merge.</p>}
          {!synced && merged && (
            <>
              {c?.problem ? <p className="notice bad">The {c.problem} in <code>.ltd/manifest.toml</code> is not the one registered here. It must be <code>{p[c.problem]}</code>.</p>
                : failed ? <p className="notice bad">The run on GitHub failed. Give its log to your AI and ask it to fix the workflow.</p>
                : <p className="waiting" role="status">{c?.run ? "GitHub is building your project. This can take a while." : "Nothing has arrived yet. If you use the workflow, it starts after the merge."}</p>}
              {c?.run && <GitHub href={`${github}/actions/runs/${c.run.id}`}>{failed ? "Open the log" : "Watch the run"}</GitHub>}
            </>
          )}
          {!synced && own}
        </Step>
        <Step n={4} title="Ask to be listed" state={pending || listed ? "done" : synced ? "doing" : "later"}>
          {synced && !pending && !listed && <><p>Your progress is here. A person takes a quick look before the project goes public.</p>
            <button type="button" disabled={busy} onClick={() => void run(async () => { await api(`/api/maintain/projects/${p.slug}/submit`, {}); await reload(); })}>Ask to be listed</button></>}
        </Step>
        <Step n={5} title={listed ? "Listed" : "On the site"} state={listed ? "done" : pending ? "doing" : "later"}>
          {pending && <p className="waiting" role="status">Waiting for that look. Nothing left for you to do; this page updates by itself.</p>}
        </Step>
      </ol>
      {!listed && <p className="muted">{error && c && `Couldn’t refresh: ${error}. `}<button type="button" className="link" onClick={() => void ask()}>Check now</button> · Stuck? Write to <Mail subject={`Help with ${p.slug}`} />.</p>}
      {(synced || listed) && own}
    </div>
  );
}
