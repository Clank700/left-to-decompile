#!/usr/bin/env python3
"""Proof of concept: game-free function tasks ("ltd.tasks/1").

  maintainer:  export --repo DIR --config tasks.json --out bundle.json.gz
  contributor: unpack --bundle FILE --symbol NAME --work DIR
               check  --work DIR
  delivery:    apply  --work DIR --repo DIR

A passing check is a *local* match. Credit still needs upstream CI and a merged pull request.
Needs ziglang (the compiler) and capstone (only to show disassembly).
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

# The contributor's machine compiles what a stranger published, so both the compiler and
# its options come from this list, never from the bundle alone.
COMPILERS = {"zig-cc-0.16.0": {"version": "0.16.0", "command": [sys.executable, "-m", "ziglang", "cc"]}}
SAFE_FLAG = re.compile(
    r"^(-target|thumb-freestanding-eabi|-mcpu=[a-z0-9_]+|-mthumb|-std=c(99|11)|-O[0123s]|-c|-g0"
    r"|-f(no-)?(freestanding|builtin|pic|pie|stack-protector|unwind-tables|asynchronous-unwind-tables"
    r"|function-sections|data-sections|ident)|-ffreestanding)$")
SYSTEM_HEADERS = {"stdint.h", "stddef.h", "stdbool.h"}
# Anything that pulls a local file into the compile, or runs code at compile time.
FORBIDDEN = re.compile(r"^\s*#\s*(include(?!\s*<(stdint|stddef|stdbool)\.h>)|embed|import|pragma)|\b(__asm__|__asm|asm|_Pragma)\b|\.incbin|\?\?=|%:", re.M)


class TaskError(Exception):
    pass


def check_flags(flags: list[str]) -> None:
    bad = [f for f in flags if not SAFE_FLAG.match(f)]
    if bad:
        raise TaskError(f"compiler options not allowed: {' '.join(bad)}")


def check_source(text: str, what: str) -> None:
    joined = re.sub(r"\\\r?\n", "", text)
    found = FORBIDDEN.search(re.sub(r"/\*.*?\*/", " ", joined, flags=re.S))
    if found:
        raise TaskError(f"{what}: not allowed in a task: {found.group(0).strip()!r}")


def elf_functions(data: bytes) -> dict[str, dict]:
    """Function name -> exact bytes and relocations, from an unlinked ELF32 little-endian object."""
    if data[:6] != b"\x7fELF\x01\x01":
        raise TaskError("expected a little-endian ELF32 object")
    header = struct.unpack_from("<HHIIIIIHHHHHH", data, 16)
    shoff, shentsize, shnum = header[5], header[10], header[11]
    sections = [struct.unpack_from("<10I", data, shoff + i * shentsize) for i in range(shnum)]

    def text(table: int, offset: int) -> str:
        start = sections[table][4] + offset
        return data[start:data.index(b"\0", start)].decode("ascii")

    symbols: dict[int, list] = {}
    for i, s in enumerate(sections):
        if s[1] == 2:  # SHT_SYMTAB
            symbols[i] = [struct.unpack_from("<IIIBBH", data, o) for o in range(s[4], s[4] + s[5], 16)]
    if not symbols:
        return {}
    (table, entries), = symbols.items()
    strings = sections[table][6]
    out: dict[str, dict] = {}
    for name, value, size, info, _, index in entries:
        if info & 15 != 2 or not size or index == 0 or index >= shnum:
            continue
        start, section = value & ~1, sections[index]
        code = data[section[4] + start:section[4] + start + size]
        relocations = []
        for r in sections:
            if r[1] not in (4, 9) or r[7] != index:
                continue
            step = 12 if r[1] == 4 else 8
            for o in range(r[4], r[4] + r[5], step):
                at, packed = struct.unpack_from("<II", data, o)
                if not start <= at < start + size:
                    continue
                sym = entries[packed >> 8]
                # A reference to a section (local rodata, jump tables) would need that data
                # compared too. Refuse rather than accept something unchecked.
                if sym[3] & 15 == 3 or not sym[0]:
                    raise TaskError(f"{text(strings, name)}: references unnamed local data; needs local matching")
                addend = struct.unpack_from("<i", data, o + 8)[0] if step == 12 else 0
                relocations.append([at - start, packed & 255, text(strings, sym[0]), addend])
        # With REL objects the addend sits in the instruction bytes, so exact bytes cover it.
        out[text(strings, name)] = {"code": code, "relocations": sorted(relocations)}
    return out


def disassemble(code: bytes) -> list[str]:
    try:
        import capstone
    except ImportError:
        return [f"{i:4x}: {code[i:i + 2].hex()}" for i in range(0, len(code), 2)]
    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB | capstone.CS_MODE_MCLASS)
    md.skipdata = True
    return [f"{i.address:4x}: {i.bytes.hex():9} {i.mnemonic} {i.op_str}".rstrip() for i in md.disasm(code, 0)]


def compile_object(compiler: str, flags: list[str], source: str, context: str) -> tuple[bytes | None, str]:
    spec = COMPILERS.get(compiler)
    if not spec:
        raise TaskError(f"unknown compiler {compiler!r}; this tool only runs {', '.join(COMPILERS)}")
    check_flags(flags)
    check_source(context, "context")
    check_source(source, "candidate")
    with tempfile.TemporaryDirectory() as tmp:
        unit, obj = Path(tmp) / "unit.c", Path(tmp) / "unit.o"
        unit.write_text(context + "\n" + source, encoding="utf-8")
        done = subprocess.run([*spec["command"], *flags, unit.name, "-o", obj.name], cwd=tmp,
                              capture_output=True, text=True, timeout=120)
        if done.returncode:
            return None, done.stderr.replace(tmp, ".")[-2000:]
        return obj.read_bytes(), ""


def context_text(repo: Path, headers: list[str]) -> str:
    parts = []
    for name in headers:
        text = (repo / name).read_text(encoding="utf-8")
        parts.append(re.sub(r"^\s*#\s*include\s*\"[^\"]*\"\s*$", "", text, flags=re.M))
    return "\n".join(parts)


def export(repo: Path, config: dict, out: Path) -> dict:
    if config.get("publish_target_code") is not True:
        raise TaskError("set publish_target_code to true only if you have the right to publish these bytes")
    check_flags(config["flags"])
    report = json.loads((repo / config["report"]).read_text(encoding="utf-8"))
    contexts: dict[str, str] = {}
    tasks, skipped = [], []
    for unit in report["units"]:
        setup = config["units"].get(unit["name"])
        if not setup:
            continue
        context = context_text(repo, setup["context"])
        check_source(context, f"context of {unit['name']}")
        key = hashlib.sha256(context.encode()).hexdigest()[:16]
        contexts[key] = context
        source = (repo / setup["source"]).read_text(encoding="utf-8")
        try:
            targets = elf_functions((repo / setup["target_object"]).read_bytes())
        except TaskError as error:
            skipped.append([unit["name"], str(error)])
            continue
        for fn in unit["functions"]:
            name = fn["name"]
            if fn.get("fuzzy_match_percent") == 100:
                continue
            # Only a stub that sits alone on its line can be replaced safely.
            stubs = [line for line in source.splitlines() if re.search(rf"\b{re.escape(name)}\s*\(.*\{{.*\}}\s*$", line)]
            if name not in targets or len(stubs) != 1:
                skipped.append([name, "no single stub line or no target symbol"])
                continue
            t = targets[name]
            tasks.append({
                "symbol": name, "unit": unit["name"], "size": len(t["code"]), "context": key,
                "fingerprint": hashlib.sha256(t["code"]).hexdigest()[:32],
                "code": base64.b64encode(t["code"]).decode(), "relocations": t["relocations"],
                "asm": disassemble(t["code"]), "source": setup["source"], "stub": stubs[0],
            })
    bundle = {"schema": "ltd.tasks/1", "compiler": config["compiler"], "flags": config["flags"],
              "contexts": contexts, "tasks": tasks}
    data = gzip.compress(json.dumps(bundle, sort_keys=True).encode(), mtime=0)  # deterministic
    out.write_bytes(data)
    return {"tasks": len(tasks), "skipped": skipped, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def read_bundle(path: Path, expected: str | None = None) -> dict:
    data = path.read_bytes()
    if len(data) > 8_000_000:
        raise TaskError("bundle too large")
    if expected and hashlib.sha256(data).hexdigest() != expected:
        raise TaskError("bundle does not match the published digest")
    bundle = json.loads(gzip.decompress(data))
    if bundle.get("schema") != "ltd.tasks/1":
        raise TaskError("unsupported bundle schema")
    return bundle


def unpack(bundle: dict, symbol: str, work: Path) -> None:
    task = next((t for t in bundle["tasks"] if t["symbol"] == symbol), None)
    if not task:
        raise TaskError(f"no task for {symbol}")
    context = bundle["contexts"][task["context"]]
    check_flags(bundle["flags"])
    check_source(context, "context")
    work.mkdir(parents=True, exist_ok=True)
    (work / "task.json").write_text(json.dumps({**task, "compiler": bundle["compiler"], "flags": bundle["flags"]}, indent=1), encoding="utf-8")
    (work / "context.h").write_text(context, encoding="utf-8")
    (work / "target.s").write_text("\n".join(task["asm"]) + "\n", encoding="utf-8")
    if not (work / "candidate.c").exists():
        (work / "candidate.c").write_text(task["stub"] + "\n", encoding="utf-8")


def check(work: Path) -> tuple[bool, list[str]]:
    task = json.loads((work / "task.json").read_text(encoding="utf-8"))
    obj, errors = compile_object(task["compiler"], task["flags"], (work / "candidate.c").read_text(encoding="utf-8"),
                                 (work / "context.h").read_text(encoding="utf-8"))
    if obj is None:
        return False, ["does not compile:", errors]
    built = elf_functions(obj).get(task["symbol"])
    if not built:
        return False, [f"no function named {task['symbol']} in candidate.c"]
    target = base64.b64decode(task["code"])
    if built["code"] == target and built["relocations"] == task["relocations"]:
        return True, [f"LOCAL MATCH {task['symbol']} ({len(target)} bytes). Upstream CI and a merge still decide."]
    lines = [f"no match: {len(built['code'])} bytes built, {len(target)} wanted"]
    if built["relocations"] != task["relocations"]:
        lines.append(f"references differ: built {built['relocations']} wanted {task['relocations']}")
    want, got = task["asm"], disassemble(built["code"])
    lines.append(f"{'target':40} | yours")
    for i in range(max(len(want), len(got))):
        a, b = want[i] if i < len(want) else "", got[i] if i < len(got) else ""
        lines.append(f"{a[6:]:40} {' ' if a[6:] == b[6:] else '|'} {b[6:]}")
    return False, lines


def apply(work: Path, repo: Path) -> str:
    ok, lines = check(work)
    if not ok:
        raise TaskError("refusing to apply a candidate that does not match")
    task = json.loads((work / "task.json").read_text(encoding="utf-8"))
    path = (repo / task["source"]).resolve()
    if not path.is_relative_to(repo.resolve()) or path.suffix != ".c":
        raise TaskError("task points outside the repository's C sources")
    source = path.read_text(encoding="utf-8")
    if source.splitlines().count(task["stub"]) != 1:
        raise TaskError("the stub changed upstream; fetch a fresh task")
    candidate = (work / "candidate.c").read_text(encoding="utf-8").strip()
    path.write_text(source.replace(task["stub"], candidate), encoding="utf-8", newline="\n")
    return f"applied {task['symbol']} to {task['source']}; now run the project's own build"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name, args in {"export": ["repo", "config", "out"], "unpack": ["bundle", "symbol", "work"],
                       "check": ["work"], "apply": ["work", "repo"]}.items():
        p = sub.add_parser(name)
        for a in args:
            p.add_argument(f"--{a}", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "export":
            config = json.loads(Path(args.config).read_text(encoding="utf-8"))
            print(json.dumps(export(Path(args.repo), config, Path(args.out))))
        elif args.command == "unpack":
            unpack(read_bundle(Path(args.bundle)), args.symbol, Path(args.work))
            print("wrote task.json, context.h, target.s and candidate.c")
        elif args.command == "check":
            ok, lines = check(Path(args.work))
            print("\n".join(lines))
            return 0 if ok else 2
        else:
            print(apply(Path(args.work), Path(args.repo)))
    except (TaskError, OSError, KeyError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"ltd-task: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
