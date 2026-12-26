#!/usr/bin/env node
// Sandbox checker for a Game Boy Advance project using agbcc. No game, Docker or Python.
//
//   node .ltd/check.mjs            build everything and write build/report.json
//   node .ltd/check.mjs NAME ...   compare these functions and show differences
//
// `--targets` records the expected bytes and is run once, on untouched sources.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const TOOLS = join(HERE, "toolkit");
const read = (path) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");

function tool(name, args) {
  return spawnSync(join(TOOLS, `${name}.exe`), args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26, timeout: 120_000 });
}

/** Compile one unit the way the project's Makefile does. */
function build(source, tmp) {
  const stem = join(tmp, source.slice(0, -2).replaceAll("/", "_"));
  const steps = [
    () => tool("cpp", ["-E", "-nostdinc", "-I", join(TOOLS, "include"), "-I", "include", source, "-o", `${stem}.i`]),
    () => tool("agbcc", [`${stem}.i`, "-O2", "-mthumb-interwork", "-fno-common", "-Wimplicit", "-Wparentheses", "-Werror",
      "-g", "-ffix-debug-line", "-o", `${stem}.s`]),
    () => {
      appendFileSync(`${stem}.s`, ".text\n\t.align\t2, 0\n");
      return tool("as", ["-mcpu=arm7tdmi", "-I", "include", "-o", `${stem}.o`, `${stem}.s`]);
    },
  ];
  for (const step of steps) {
    const done = step();
    if (done.error) throw done.error;
    if (done.status !== 0) return { errors: done.stderr.slice(-3000) };
  }
  return { object: `${stem}.o` };
}

/** name -> bytes and references of every function in an ELF32 object. */
function functions(path) {
  const data = readFileSync(path);
  const u16 = (o) => data.readUInt16LE(o);
  const u32 = (o) => data.readUInt32LE(o);
  const shoff = u32(32), shentsize = u16(46), shnum = u16(48), shstrndx = u16(50);
  const sections = Array.from({ length: shnum }, (_, i) =>
    Array.from({ length: 10 }, (_, j) => u32(shoff + i * shentsize + j * 4)));
  const text = (table, offset) => {
    const start = sections[table][4] + offset;
    return data.toString("latin1", start, data.indexOf(0, start));
  };
  const symtab = sections.find((s) => s[1] === 2);
  const symbols = [];
  for (let o = symtab[4]; o < symtab[4] + symtab[5]; o += 16)
    symbols.push({ name: u32(o), value: u32(o + 4), size: u32(o + 8), info: data[o + 12], index: u16(o + 14) });
  const strings = symtab[6];
  const isFunction = (s) => (s.info & 15) === 2 && s.size && s.index > 0 && s.index < shnum;
  const starts = new Map(symbols.filter(isFunction).map((s) => [`${s.index}:${(s.value & ~1) >>> 0}`, text(strings, s.name)]));
  const out = new Map();
  for (const symbol of symbols.filter(isFunction)) {
    const { index, size } = symbol;
    const start = (symbol.value & ~1) >>> 0;
    const code = Buffer.from(data.subarray(sections[index][4] + start, sections[index][4] + start + size));
    const refs = [];
    let local = false;
    for (const r of sections) {
      if (r[1] !== 9 || r[7] !== index) continue;
      for (let o = r[4]; o < r[4] + r[5]; o += 8) {
        const at = u32(o), packed = u32(o + 4);
        if (at < start || at >= start + size) continue;
        const target = symbols[packed >>> 8];
        if ((target.info & 15) === 3) { // a section: constants or jump tables of this unit
          local = true;
          if (target.index === index) // make jump tables independent of the function's position
            code.writeUInt32LE((code.readUInt32LE(at - start) - start) >>> 0, at - start);
          refs.push([at - start, packed & 255, text(shstrndx, sections[target.index][0])]);
        } else refs.push([at - start, packed & 255, text(strings, target.name)]);
      }
    }
    // A call to a neighbour in the same file is a distance, not a reference. Name the
    // callee so that other functions growing or shrinking does not change this one.
    const relocated = new Set(refs.map((ref) => ref[0]));
    for (let at = 0; at + 3 < size; at += 2) {
      const high = code.readUInt16LE(at), low = code.readUInt16LE(at + 2);
      if (relocated.has(at) || high >> 11 !== 0b11110 || low >> 11 !== 0b11111) continue;
      let offset = ((high & 0x7ff) << 12) | ((low & 0x7ff) << 1);
      if (offset & 0x400000) offset -= 0x800000;
      const callee = starts.get(`${index}:${start + at + 4 + offset}`);
      if (callee) {
        refs.push([at, 10, callee]);
        code.fill(0, at, at + 4);
      }
    }
    refs.sort((a, b) => a[0] - b[0]);
    out.set(text(strings, symbol.name), { code: code.toString("base64"), refs, start, size, local });
  }
  return out;
}

/** [start, end] of the C definition of `name`, or null. */
export function definition(source, name) {
  const m = new RegExp(`^[A-Za-z_][^\\n;{}=]*?\\b${name}\\s*\\([^;{]*\\)\\s*\\{`, "m").exec(source);
  if (!m) return null;
  let depth = 1, i = m.index + m[0].length;
  for (; depth && i < source.length; i++) depth += source[i] === "{" ? 1 : source[i] === "}" ? -1 : 0;
  return [m.index, i];
}

/**
 * Assembly pasted into a function compiles to the right bytes but matches nothing.
 * `strict` (open tasks) allows none at all; upstream's matched functions may use hints.
 */
export function writtenInC(source, name, strict) {
  if (source.includes(`nonmatching/${name}.s`)) return false;
  const at = definition(source, name);
  const banned = new RegExp(`\\bNAKED\\b|LTD: match me${strict ? "|\\basm\\w*\\b|__asm" : ""}`);
  return Boolean(at) && !banned.test(source.slice(...at));
}

function dump(object, fn) {
  const done = tool("objdump", ["-dr", "-M", "force-thumb", `--start-address=${fn.start}`,
    `--stop-address=${fn.start + fn.size}`, object]);
  return done.stdout.split(/\r?\n/).filter((line) => /^\s+[0-9a-f]+:/.test(line))
    .map((line) => line.slice(line.indexOf(":") + 1)).join("\n");
}

const same = (a, b) => a.code === b.code && JSON.stringify(a.refs) === JSON.stringify(b.refs);

function recordTargets(tmp) {
  const targets = {};
  const sources = readdirSync(join(ROOT, "src"), { recursive: true })
    .map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => f.endsWith(".c")).sort();
  for (const source of sources) {
    const { object, errors } = build(source, tmp);
    if (!object) throw new Error(`${source} does not compile:\n${errors}`);
    for (const [name, fn] of functions(object)) targets[name] = { ...fn, source, asm: dump(object, fn) };
  }
  writeFileSync(join(HERE, "targets.json"), JSON.stringify(targets));
  console.log(`recorded ${Object.keys(targets).length} functions`);
}

function check(names, tmp) {
  const targets = JSON.parse(read(".ltd/targets.json"));
  const unknown = names.filter((n) => !Object.hasOwn(targets, n));
  if (unknown.length) return console.error(`unknown function: ${unknown.join(" ")}`), 1;
  const wanted = names.length ? names : Object.keys(targets);
  const open = new Set(existsSync(join(HERE, "open.json")) ? JSON.parse(read(".ltd/open.json")) : []);
  const built = new Map();
  for (const source of [...new Set(wanted.map((n) => targets[n].source))].sort()) {
    const { object, errors } = build(source, tmp);
    if (!object) return console.log(`${source} does not compile:\n${errors}`), 2;
    built.set(source, { object, got: functions(object), text: read(source) });
  }
  const units = {}, prints = {};
  let matched = 0;
  for (const name of wanted) {
    const want = targets[name];
    const { object, got, text } = built.get(want.source);
    const inC = writtenInC(text, name, open.has(name));
    const ok = inC && got.has(name) && same(got.get(name), want);
    if (ok) matched++;
    const unit = `${want.source.slice(0, -2)}.o`;
    (units[unit] ??= []).push({ name, size: String(want.size), fuzzy_match_percent: ok ? 100 : 0 });
    (prints[unit] ??= {})[name] = createHash("sha256").update(want.code + JSON.stringify(want.refs)).digest("hex").slice(0, 32);
    if (!names.length) continue;
    if (ok) console.log(`MATCH ${name} (${want.size} bytes)`);
    else if (!inC) console.log(`NOT MATCHED ${name}: it is still a stub or assembly; write it in C`);
    else if (!got.has(name)) console.log(`NOT MATCHED ${name}: no function of that name was built`);
    else console.log(`NOT MATCHED ${name}: ${got.get(name).size} bytes built, ${want.size} wanted\n--- wanted\n${want.asm}\n--- yours\n${dump(object, got.get(name))}`);
  }
  if (names.length) return matched === wanted.length ? 0 : 2;
  mkdirSync(join(ROOT, "build"), { recursive: true });
  const report = { version: 2, units: Object.entries(units).map(([name, list]) => ({ name, functions: list })) };
  writeFileSync(join(ROOT, "build/report.json"), JSON.stringify(report));
  writeFileSync(join(ROOT, "build/fingerprints.json"), JSON.stringify(prints));
  console.log(`matched ${matched}/${wanted.length} functions; wrote build/report.json`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const tmp = mkdtempSync(join(tmpdir(), "ltd-"));
  try {
    process.exitCode = args[0] === "--targets" ? (recordTargets(tmp), 0) : check(args, tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
