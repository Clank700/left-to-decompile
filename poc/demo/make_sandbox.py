#!/usr/bin/env python3
"""Turn a private copy of jellees/bkgr into a role-play project.

  python poc/demo/make_sandbox.py SOURCE_CLONE NEW_SANDBOX_DIR

The 16 functions upstream has not matched are mostly very hard, so 12 small
matched ones are blanked out as practice. Their real answers are public upstream:
this tests the workflow, not whether a model can do unseen work.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import check  # noqa: E402

AGENT_MD = """# Matching rules for this sandbox

This is a private practice copy. **Do not add a remote, push, fork or open a pull
request, and do not search for or download the original project.** Ignore any LTD
instruction about delivery: commit locally, then `submit --matched`.

No game is needed. Docker Desktop must be running.

1. Names of your claimed functions:
   `node ~/ltd.mjs resolve --report build/report.json` (run `python .ltd/check.py` first)
2. The function is in `src/`. It is either a stub marked `LTD: match me`, or an
   `#ifndef NONMATCHING` block that includes assembly. Replace it with C.
3. The wanted code is in `targets/NAME.s` or `asm/nonmatching/NAME.s`.
4. Check: `python .ltd/check.py NAME`. Only `MATCH` counts. No inline assembly.
5. Do not edit `.ltd/`, `targets/` or other functions.
"""
MANIFEST = """[project]
slug = "bkgr-sandbox"
target = "gba"
url = "http://localhost:8787"
report = "../build/report.json"
fingerprints = "../build/fingerprints.json"
"""


def git(cwd, *args):
    subprocess.run(["git", "-c", "user.name=demo", "-c", "user.email=demo@localhost", "-c", "core.autocrlf=false", *args],
                   cwd=cwd, check=True, capture_output=True)


def main():
    upstream, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    if out.exists():
        sys.exit(f"{out} already exists")
    for name in ("src", "include", "asm/nonmatching"):
        shutil.copytree(upstream / name, out / name)
    (out / ".ltd").mkdir()
    shutil.copy(HERE / "check.py", out / ".ltd/check.py")
    shutil.copy(HERE.parents[1] / "integration/export.py", out / ".ltd/export.py")
    (out / ".ltd/manifest.toml").write_text(MANIFEST, encoding="utf-8")
    (out / ".ltd/AGENT.md").write_text(AGENT_MD, encoding="utf-8")
    (out / ".gitignore").write_text("build/\n", encoding="utf-8")
    subprocess.run([sys.executable, "-B", str(out / ".ltd/check.py"), "--targets"], check=True)

    targets = json.loads((out / ".ltd/targets.json").read_text(encoding="utf-8"))
    nonmatching = {p.stem for p in (out / "asm/nonmatching").glob("*.s")}
    # Practice functions must not own constants, or blanking them would move other code's data.
    usable = sorted(
        (fn["size"], name) for name, fn in targets.items()
        if 16 <= fn["size"] <= 200 and not fn["local"] and name not in nonmatching
        and check.written_in_c((out / fn["source"]).read_text(encoding="utf-8"), name, True))
    practice = [usable[i * (len(usable) - 1) // 11][1] for i in range(12)]
    for name in practice:
        path = out / targets[name]["source"]
        source = path.read_text(encoding="utf-8")
        start, end = check.definition(source, name)
        signature = source[start:source.index("{", start)].rstrip()
        # Keep the line count: ASSERT compiles __LINE__ into every later function.
        padding = "\n" * max(0, source[start:end].count("\n") - signature.count("\n") - 2)
        stub = f"{signature} {{\n    /* LTD: match me */\n{padding}}}"
        path.write_text(source[:start] + stub + source[end:], encoding="utf-8", newline="\n")
    (out / ".ltd/open.json").write_text(json.dumps(sorted(set(practice) | nonmatching)), encoding="utf-8")
    (out / "targets").mkdir()
    for name in practice:
        (out / f"targets/{name}.s").write_text(targets[name]["asm"] + "\n", encoding="utf-8")
    git(out, "init", "-q", "-b", "main")
    git(out, "add", "-A")
    git(out, "commit", "-qm", "Practice copy")
    print(json.dumps({"practice": {n: targets[n]["size"] for n in practice}, "unmatched_upstream": len(nonmatching)}))


if __name__ == "__main__":
    main()
