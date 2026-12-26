#!/usr/bin/env python3
"""Local end-to-end run: real worker, D1, exporter, agent CLI and compiler.

Usage (from a Python that has the fixture's pinned ziglang installed):
    python tools/e2e.py --fixture DIR --reference DIR --work EMPTY_DIR

Accounts and the approved project are seeded straight into the local database
because GitHub sign-in cannot run locally; everything after that is the real
protocol. The "agent" solves tasks by copying functions from --reference, which
stands in for model output. Accepted credit needs a real merged pull request, so
this run stops at "verified" and checks that nothing was credited.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
PORT = 8797
URL = f"http://127.0.0.1:{PORT}"
WRANGLER = ["node", str(REPO / "node_modules/wrangler/bin/wrangler.js")]
os.environ.update(PYTHONDONTWRITEBYTECODE="1", CI="1", WRANGLER_SEND_METRICS="false")


def run(args, cwd=REPO, env=None, ok=True):
    r = subprocess.run(args, cwd=cwd, env={**os.environ, **(env or {})}, capture_output=True, text=True, encoding="utf-8",
                       stdin=subprocess.DEVNULL, timeout=180)
    if ok and r.returncode:
        sys.exit(f"FAILED {args[-6:]}\n{r.stdout}\n{r.stderr}")
    return r.stdout


def sql(state, statement):
    out = run([*WRANGLER, "d1", "execute", "ltd", "--local", "--persist-to", str(state), "--json", "--command", statement])
    return json.loads(out)[-1]["results"]


def check(label, condition):
    print(("PASS " if condition else "FAIL ") + label)
    if not condition:
        sys.exit(1)


def function_source(path, name):
    """The full definition of `name` in a C file, found by brace matching."""
    text = path.read_text(encoding="utf-8")
    m = re.search(rf"^[A-Za-z_][^\n;{{]*\b{name}\s*\([^)]*\)\s*\{{", text, re.M)
    depth, i = 1, m.end()
    while depth:
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        i += 1
    return text[m.start():i]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixture", type=Path, required=True)
    ap.add_argument("--reference", type=Path, required=True)
    ap.add_argument("--work", type=Path, required=True)
    args = ap.parse_args()
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    if any(work.iterdir()):
        sys.exit("--work must be empty")
    state, repo = work / "state", work / "project"

    shutil.copytree(args.fixture, repo, ignore=shutil.ignore_patterns("build", "__pycache__"))
    (repo / ".ltd").mkdir()
    shutil.copy(REPO / "integration/export.py", repo / ".ltd/export.py")
    (repo / ".ltd/manifest.toml").write_text(
        f'[project]\nslug = "ltd-fixture"\ntarget = "thumb-v1"\nurl = "{URL}"\n'
        'report = "../build/report.json"\nfingerprints = "../build/fingerprints.json"\n', encoding="utf-8")
    git = lambda *a: run(["git", "-c", "user.name=e2e", "-c", "user.email=e2e@localhost", *a], cwd=repo)
    git("init", "-q", "-b", "main")
    build = lambda: run([sys.executable, "tools/check.py"], cwd=repo)
    commit = lambda message: (git("add", "-A"), git("commit", "-qm", message))
    commit("initial")

    run([*WRANGLER, "d1", "migrations", "apply", "ltd", "--local", "--persist-to", str(state)], env={"CI": "1"})
    now = int(time.time())
    tokens = {n: f"ltd_agent_{n}_{'x' * 30}" for n in ("maintainer", "alice", "bob")}
    sync_token = "ltd_sync_" + "s" * 40
    seed = []
    for i, (name, token) in enumerate(tokens.items(), 1):
        seed.append(f"INSERT INTO users (id, github_id, login, created_at) VALUES ({i}, {i}, '{name}', {now})")
        seed.append("INSERT INTO tokens (hash, kind, user_id, label, created_at, expires_at) VALUES "
                    f"('{hashlib.sha256(token.encode()).hexdigest()}', 'agent', {i}, 'e2e', {now}, {now + 3600})")
    seed.append(
        "INSERT INTO projects (id, slug, name, summary, repo_id, repo_full_name, default_branch, target, platform, arch,"
        " compiler, maintainer_id, terms_version, terms_accepted_at, status, legal_basis, created_at) VALUES "
        f"(1, 'ltd-fixture', 'LTD fixture', 'Original C challenge', 1, 'local/fixture', 'main', 'thumb-v1',"
        f" 'Bare metal', 'ARM Thumb', 'ziglang 0.16.0', 1, 'local', {now}, 'approved', 'original', {now})")
    seed.append("INSERT INTO tokens (hash, kind, user_id, project_id, label, created_at, expires_at) VALUES "
                f"('{hashlib.sha256(sync_token.encode()).hexdigest()}', 'sync', 1, 1, 'e2e', {now}, {now + 3600})")
    sql(state, "; ".join(seed))

    log = open(work / "server.log", "w")
    server = subprocess.Popen([*WRANGLER, "dev", "--port", str(PORT), "--persist-to", str(state)], cwd=REPO,
                              stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"{URL}/api/meta", timeout=2)
                break
            except OSError:
                time.sleep(1)

        def sync():
            build()
            return json.loads(run([sys.executable, ".ltd/export.py"], cwd=repo, env={"LTD_SYNC_TOKEN": sync_token}))

        def cli(who, *a, ok=True):
            out = run(["node", str(REPO / "public/cli/ltd.mjs"), *a], env={"LTD_URL": URL, "LTD_TOKEN": tokens[who]}, ok=ok)
            return json.loads(out) if out.strip() else None

        first = sync()
        stats = json.loads(sql(state, "SELECT stats_json FROM projects")[0]["stats_json"])
        print(f"     synced {first['changed']} functions, {stats['matched']} already matched")
        check("real metadata synchronised from the compiler output", stats["total"] == first["changed"] > 10)

        report = str(repo / "build/report.json")
        with ThreadPoolExecutor(3) as pool:
            claims = dict(zip(tokens, pool.map(
                lambda who: cli(who, "claim", "--count", "3", "--max-tier", "6", "--model", "e2e-stand-in", "--agent", "e2e"), tokens)))
        for who, claim in claims.items():  # names for tasks already held, without claiming more
            names = {r["id"]: r for r in cli(who, "resolve", "--report", report)}
            claim["tasks"] = [{**task, **names[task["id"]]} for task in claim["tasks"]]
        ids = [t["id"] for c in claims.values() for t in c["tasks"]]
        check(f"three concurrent agents hold {len(ids)} distinct tasks", len(ids) == len(set(ids)) == 9)

        solved = claims["alice"]["tasks"]
        for t in solved:
            path = repo / t["unit_name"].replace(".o", ".c")
            old = function_source(path, t["symbol"])
            path.write_text(path.read_text(encoding="utf-8").replace(old, function_source(args.reference / path.name, t["symbol"])), encoding="utf-8")
        build()
        rows = {(u["name"], f["name"]): f["fuzzy_match_percent"]
                for u in json.loads(Path(report).read_text())["units"] for f in u["functions"]}
        check("alice's functions match byte for byte under the pinned compiler",
              all(rows[t["unit_name"], t["symbol"]] == 100 for t in solved))

        for who in ("alice", "bob"):  # bob reports success without doing anything
            out = cli(who, "submit", "--claim", claims[who]["claim_id"], "--matched", ",".join(t["id"] for t in claims[who]["tasks"]))
            check(f"{who}'s outcome is recorded as reported only", all(r["status"] == "recorded" for r in out["results"]))

        commit("alice: match three functions")
        sync()
        status = {w: [s["status"] for s in cli(w, "status")["submissions"]] for w in ("alice", "bob")}
        check("upstream report verifies alice's matches", status["alice"] == ["verified"] * 3)
        check("bob's unsupported claim stays unverified", status["bob"] == ["reported"] * 3)
        check("no credit without a merged pull request",
              sql(state, "SELECT COUNT(*) AS n FROM submissions WHERE status = 'accepted'")[0]["n"] == 0)

        sql(state, f"UPDATE claims SET expires_at = {now - 1} WHERE user_id = 1")
        lapsed = {t["id"] for t in claims["maintainer"]["tasks"]}
        again = cli("bob", "claim", "--count", "10", "--max-tier", "6")
        check("expired reservations are handed out again", lapsed <= {t["id"] for t in again["tasks"]})
        check("submitted and matched functions are not", not ({t["id"] for c in (claims["alice"], claims["bob"]) for t in c["tasks"]} & {t["id"] for t in again["tasks"]}))
    finally:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(server.pid), "/T", "/F"], capture_output=True)
        else:
            server.terminate()
        log.close()


if __name__ == "__main__":
    main()
