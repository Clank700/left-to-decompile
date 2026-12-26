#!/usr/bin/env python3
"""Sandbox checker for a Game Boy Advance project using agbcc. No game needed.

  python .ltd/check.py            build everything and write build/report.json
  python .ltd/check.py NAME ...   compare these functions and show differences

The compiler runs in the `ltd-agbcc` container with no network. `--targets`
records the expected bytes and is run once, on untouched sources.
"""
import base64
import hashlib
import json
import re
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INSIDE = Path("/opt/agbcc").exists()


def run(*args):
    return subprocess.run(args, cwd=ROOT, capture_output=True, text=True)


def build(source: str):
    """Compile one unit the way the project's Makefile does. Returns (object, errors)."""
    stem = "/tmp/" + source[:-2].replace("/", "_")
    steps = [
        ("cpp", "-I", "/opt/agbcc/include", "-nostdinc", "-undef", "-iquote", "include", "-Wno-trigraphs", source, "-o", stem + ".i"),
        ("/opt/agbcc/bin/agbcc", stem + ".i", "-O2", "-mthumb-interwork", "-fno-common", "-Wimplicit", "-Wparentheses",
         "-Werror", "-g", "-ffix-debug-line", "-o", stem + ".s"),
        ("sh", "-c", f"printf '.text\\n\\t.align\\t2, 0\\n' >> {stem}.s"),
        ("arm-none-eabi-as", "-mcpu=arm7tdmi", "-I", "include", "-o", stem + ".o", stem + ".s"),
    ]
    for step in steps:
        done = run(*step)
        if done.returncode:
            return None, done.stderr[-3000:]
    return stem + ".o", ""


def functions(path: str) -> dict:
    """name -> bytes and references of every function in an ELF32 object."""
    data = Path(path).read_bytes()
    header = struct.unpack_from("<HHIIIIIHHHHHH", data, 16)
    shoff, shentsize, shnum, shstrndx = header[5], header[10], header[11], header[12]
    sections = [struct.unpack_from("<10I", data, shoff + i * shentsize) for i in range(shnum)]

    def text(table, offset):
        start = sections[table][4] + offset
        return data[start:data.index(b"\0", start)].decode()

    table, symtab = next((i, s) for i, s in enumerate(sections) if s[1] == 2)
    symbols = [struct.unpack_from("<IIIBBH", data, o) for o in range(symtab[4], symtab[4] + symtab[5], 16)]
    strings = symtab[6]
    starts = {(index, value & ~1): text(strings, name) for name, value, size, info, _, index in symbols
              if info & 15 == 2 and size}
    out = {}
    for name, value, size, info, _, index in symbols:
        if info & 15 != 2 or not size or not 0 < index < shnum:
            continue
        start = value & ~1
        code = bytearray(data[sections[index][4] + start:sections[index][4] + start + size])
        refs, local = [], False
        for r in sections:
            if r[1] != 9 or r[7] != index:
                continue
            for o in range(r[4], r[4] + r[5], 8):
                at, packed = struct.unpack_from("<II", data, o)
                if not start <= at < start + size:
                    continue
                sym = symbols[packed >> 8]
                if sym[3] & 15 == 3:  # a section: constants or jump tables of this unit
                    target = text(shstrndx, sections[sym[5]][0])
                    local = True
                    if sym[5] == index:  # make jump tables independent of the function's position
                        word = struct.unpack_from("<I", code, at - start)[0] - start
                        struct.pack_into("<I", code, at - start, word & 0xFFFFFFFF)
                else:
                    target = text(strings, sym[0])
                refs.append([at - start, packed & 255, target])
        # A call to a neighbour in the same file is a distance, not a reference. Name the
        # callee so that other functions growing or shrinking does not change this one.
        relocated = {at for at, _, _ in refs}
        for at in range(0, size - 3, 2):
            high, low = struct.unpack_from("<HH", code, at)
            if at in relocated or high >> 11 != 0b11110 or low >> 11 != 0b11111:
                continue
            offset = ((high & 0x7FF) << 12) | ((low & 0x7FF) << 1)
            offset -= (offset & 0x400000) << 1
            callee = starts.get((index, start + at + 4 + offset))
            if callee:
                refs.append([at, 10, callee])
                code[at:at + 4] = b"\0\0\0\0"
        out[text(strings, name)] = {"code": base64.b64encode(bytes(code)).decode(), "refs": sorted(refs),
                                    "start": start, "size": size, "local": local}
    return out


def definition(source: str, name: str):
    """(start, end) of the C definition of `name`, or None."""
    m = re.search(rf"^[A-Za-z_][^\n;{{}}=]*?\b{name}\s*\([^;{{]*\)\s*\{{", source, re.M)
    if not m:
        return None
    depth, i = 1, m.end()
    while depth and i < len(source):
        depth += {"{": 1, "}": -1}.get(source[i], 0)
        i += 1
    return m.start(), i


def written_in_c(source: str, name: str, strict: bool) -> bool:
    """Assembly pasted into a function compiles to the right bytes but matches nothing.

    `strict` (open tasks) allows no assembly at all; upstream's own matched functions
    may use small inline hints.
    """
    if f"nonmatching/{name}.s" in source:
        return False
    at = definition(source, name)
    banned = r"\bNAKED\b|LTD: match me" + (r"|\basm\w*\b|__asm" if strict else "")
    return bool(at) and not re.search(banned, source[at[0]:at[1]])


def dump(obj: str, fn: dict) -> str:
    out = run("arm-none-eabi-objdump", "-dr", "-M", "force-thumb", f"--start-address={fn['start']}",
              f"--stop-address={fn['start'] + fn['size']}", obj).stdout
    lines = [line.split(":", 1)[1] for line in out.splitlines() if re.match(r"\s+[0-9a-f]+:", line)]
    return "\n".join(lines)


def same(a: dict, b: dict) -> bool:
    return a["code"] == b["code"] and a["refs"] == b["refs"]


def record_targets():
    targets = {}
    for path in sorted((ROOT / "src").rglob("*.c")):
        source = path.relative_to(ROOT).as_posix()
        obj, errors = build(source)
        if not obj:
            sys.exit(f"{source} does not compile:\n{errors}")
        for name, fn in functions(obj).items():
            targets[name] = {**fn, "source": source, "asm": dump(obj, fn)}
    (ROOT / ".ltd/targets.json").write_text(json.dumps(targets), encoding="utf-8")
    print(f"recorded {len(targets)} functions")


def check(names: list):
    targets = json.loads((ROOT / ".ltd/targets.json").read_text(encoding="utf-8"))
    unknown = [n for n in names if n not in targets]
    if unknown:
        sys.exit(f"unknown function: {' '.join(unknown)}")
    wanted = names or list(targets)
    listed = ROOT / ".ltd/open.json"
    practice = set(json.loads(listed.read_text(encoding="utf-8"))) if listed.exists() else set()
    built = {}
    for source in sorted({targets[n]["source"] for n in wanted}):
        obj, errors = build(source)
        if not obj:
            print(f"{source} does not compile:\n{errors}")
            sys.exit(2)
        built[source] = (obj, functions(obj), (ROOT / source).read_text(encoding="utf-8"))
    units, prints, matched = {}, {}, 0
    for name in wanted:
        want = targets[name]
        obj, got, source = built[want["source"]]
        in_c = written_in_c(source, name, name in practice)
        ok = in_c and name in got and same(got[name], want)
        matched += ok
        unit = want["source"][:-2] + ".o"
        units.setdefault(unit, []).append({"name": name, "size": str(want["size"]), "fuzzy_match_percent": 100 if ok else 0})
        prints.setdefault(unit, {})[name] = hashlib.sha256((want["code"] + json.dumps(want["refs"])).encode()).hexdigest()[:32]
        if names:
            if ok:
                print(f"MATCH {name} ({want['size']} bytes)")
            elif not in_c:
                print(f"NOT MATCHED {name}: it is still a stub or assembly; write it in C")
            elif name not in got:
                print(f"NOT MATCHED {name}: no function of that name was built")
            else:
                print(f"NOT MATCHED {name}: {got[name]['size']} bytes built, {want['size']} wanted\n"
                      f"--- wanted\n{want['asm']}\n--- yours\n{dump(obj, got[name])}")
    if names:
        sys.exit(0 if matched == len(wanted) else 2)
    (ROOT / "build").mkdir(exist_ok=True)
    report = {"version": 2, "units": [{"name": u, "functions": f} for u, f in units.items()]}
    (ROOT / "build/report.json").write_text(json.dumps(report), encoding="utf-8")
    (ROOT / "build/fingerprints.json").write_text(json.dumps(prints), encoding="utf-8")
    print(f"matched {matched}/{len(wanted)} functions; wrote build/report.json")


def main():
    args = sys.argv[1:]
    if not INSIDE:
        inside = ["docker", "run", "--rm", "--network", "none", "-v", f"{ROOT}:/work", "ltd-agbcc",
                  "python3", "-B", ".ltd/check.py", *args]
        sys.exit(subprocess.run(inside).returncode)
    record_targets() if args == ["--targets"] else check(args)


if __name__ == "__main__":
    main()
