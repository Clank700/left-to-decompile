#!/usr/bin/env node
// Turn a private copy of jellees/bkgr into a role-play project.
//
//   node poc/demo/make_sandbox.mjs SOURCE_CLONE TOOLKIT_DIR NEW_SANDBOX_DIR
//
// The functions upstream has not matched are mostly very hard, so 12 small matched
// ones are blanked out as practice. Their real answers are public upstream: this
// tests the workflow, not whether a model can do unseen work.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { definition, writtenInC } from "./check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const [upstream, toolkit, out] = process.argv.slice(2).map((p) => resolve(p));
if (existsSync(out)) throw new Error(`${out} already exists`);

const AGENT_MD = `# Matching rules for this sandbox

This is a private practice copy. **Do not add a remote, push, fork or open a pull
request, and do not search for or download the original project.** Ignore any LTD
instruction about delivery: commit locally, then \`submit --matched\`.

No game is needed. Windows and Node only; the compiler is in \`.ltd/toolkit\`.

1. Run \`node .ltd/check.mjs\` once, then get the names of your claimed functions:
   \`node ~/ltd.mjs resolve --report build/report.json\`
2. The function is in \`src/\`. It is either a stub marked \`LTD: match me\`, or an
   \`#ifndef NONMATCHING\` block that includes assembly. Replace it with C.
3. The wanted code is in \`targets/NAME.s\` or \`asm/nonmatching/NAME.s\`.
4. Check: \`node .ltd/check.mjs NAME\`. Only \`MATCH\` counts. No inline assembly.
5. Do not edit \`.ltd/\`, \`targets/\` or other functions.
`;
const MANIFEST = `[project]
slug = "bkgr-sandbox"
target = "gba"
url = "http://localhost:8787"
report = "../build/report.json"
fingerprints = "../build/fingerprints.json"
`;

for (const dir of ["src", "include", "asm/nonmatching"]) cpSync(join(upstream, dir), join(out, dir), { recursive: true });
mkdirSync(join(out, ".ltd"));
cpSync(toolkit, join(out, ".ltd/toolkit"), { recursive: true });
copyFileSync(join(HERE, "check.mjs"), join(out, ".ltd/check.mjs"));
copyFileSync(join(HERE, "../../integration/export.py"), join(out, ".ltd/export.py"));
writeFileSync(join(out, ".ltd/manifest.toml"), MANIFEST);
writeFileSync(join(out, ".ltd/AGENT.md"), AGENT_MD);
writeFileSync(join(out, ".gitignore"), "build/\n");
execFileSync(process.execPath, [join(out, ".ltd/check.mjs"), "--targets"], { stdio: "inherit" });

const targets = JSON.parse(readFileSync(join(out, ".ltd/targets.json"), "utf8"));
const nonmatching = new Set(readdirSync(join(out, "asm/nonmatching")).map((f) => f.replace(/\.s$/, "")));
const read = (file) => readFileSync(join(out, file), "utf8").replace(/\r\n/g, "\n");
// Practice functions must not own constants, or blanking them would move other code's data.
const usable = Object.entries(targets)
  .filter(([name, fn]) => fn.size >= 16 && fn.size <= 200 && !fn.local && !nonmatching.has(name)
    && writtenInC(read(fn.source), name, true))
  .sort(([a, x], [b, y]) => x.size - y.size || (a < b ? -1 : 1));
const practice = Array.from({ length: 12 }, (_, i) => usable[Math.floor((i * (usable.length - 1)) / 11)][0]);
mkdirSync(join(out, "targets"));
for (const name of practice) {
  const file = targets[name].source;
  const source = read(file);
  const [start, end] = definition(source, name);
  const signature = source.slice(start, source.indexOf("{", start)).trimEnd();
  // Keep the line count: ASSERT compiles __LINE__ into every later function.
  const lines = (text) => text.split("\n").length - 1;
  const padding = "\n".repeat(Math.max(0, lines(source.slice(start, end)) - lines(signature) - 2));
  writeFileSync(join(out, file), `${source.slice(0, start)}${signature} {\n    /* LTD: match me */\n${padding}}${source.slice(end)}`);
  writeFileSync(join(out, `targets/${name}.s`), `${targets[name].asm}\n`);
}
writeFileSync(join(out, ".ltd/open.json"), JSON.stringify([...new Set([...practice, ...nonmatching])].sort()));

const git = (...args) => execFileSync("git", ["-c", "user.name=demo", "-c", "user.email=demo@localhost",
  "-c", "core.autocrlf=false", ...args], { cwd: out, stdio: "ignore" });
git("init", "-q", "-b", "main");
git("add", "-A");
git("commit", "-qm", "Practice copy");
console.log("practice:", practice.map((n) => `${n} (${targets[n].size})`).join(", "));
