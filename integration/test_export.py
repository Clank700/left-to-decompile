from __future__ import annotations

import contextlib
import json
import os
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import export


class SyncStub(BaseHTTPRequestHandler):
    state: dict[str, dict] = {}
    posts: list[dict] = []

    def log_message(self, _format: str, *args: object) -> None:
        pass

    def do_GET(self) -> None:  # noqa: N802
        if not self.path.endswith("/index"):
            self.send_error(404)
            return
        rows = [self.state[k] for k in sorted(self.state)]
        body = {"functions": rows, "next": None}
        self._json(200, body)

    def do_POST(self) -> None:  # noqa: N802
        if not self.path.endswith("/report"):
            self.send_error(404)
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.posts.append(body)
        for item in body["functions"]:
            self.state[item["id"]] = {**item, "matched": int(item["matched"])}
        for ident in body["remove"]:
            self.state.pop(ident, None)
        self._json(200, {"ok": True})

    def _json(self, status: int, value: dict) -> None:
        data = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class ExportTests(unittest.TestCase):
    def setUp(self) -> None:
        SyncStub.state = {}
        SyncStub.posts = []
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), SyncStub)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ltd = self.root / ".ltd"
        self.ltd.mkdir()
        self.manifest = self.ltd / "manifest.toml"
        self.report = self.root / "objdiff.json"
        self.manifest.write_text(
            "[project]\nslug='example-project'\ntarget='v1'\n"
            f"url='http://127.0.0.1:{self.server.server_port}'\nreport='../objdiff.json'\n",
            encoding="utf-8",
        )
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "LTD tests")
        self.git("add", ".ltd/manifest.toml")
        self.git("commit", "-qm", "test manifest")

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.temp.cleanup()

    def git(self, *args: str) -> str:
        return subprocess.check_output(["git", *args], cwd=self.root, text=True, stderr=subprocess.PIPE).strip()

    def write_report(self, count: int, altered: set[int] | None = None) -> None:
        altered = altered or set()
        functions = []
        for i in range(count):
            fn = {"name": f"symbol_{i:04}", "size": str(64 + (1 if i in altered else 0)), "fuzzy_match_percent": 100}
            functions.append(fn)
        self.report.write_text(json.dumps({"units": [{"name": "unit.o", "functions": functions}]}), encoding="utf-8")

    def run_export(self, *args: str) -> int:
        with patch.dict(os.environ, {"LTD_SYNC_TOKEN": "ltd_sync_test",
                                     "LTD_URL": f"http://127.0.0.1:{self.server.server_port}"}, clear=False), contextlib.chdir(self.root):
            return export.main(["--manifest", str(self.manifest), "--allow-dirty", *args])

    def test_end_to_end_diff_chunking_and_empty_final(self) -> None:
        self.write_report(405)
        self.assertEqual(self.run_export(), 0)
        self.assertEqual([len(p["functions"]) for p in SyncStub.posts], [200, 200, 5])
        self.assertEqual([p["final"] for p in SyncStub.posts], [False, False, True])
        self.assertEqual(len(SyncStub.state), 405)

        SyncStub.posts.clear()
        self.write_report(404, {3})
        self.assertEqual(self.run_export(), 0)
        self.assertEqual(len(SyncStub.posts), 1)
        self.assertEqual(len(SyncStub.posts[0]["functions"]), 1)
        self.assertEqual(len(SyncStub.posts[0]["remove"]), 1)
        self.assertTrue(SyncStub.posts[0]["final"])
        self.assertEqual(len(SyncStub.state), 404)

        SyncStub.posts.clear()
        self.assertEqual(self.run_export(), 0)
        self.assertEqual(len(SyncStub.posts), 1)
        self.assertEqual(SyncStub.posts[0]["functions"], [])
        self.assertEqual(SyncStub.posts[0]["remove"], [])
        self.assertTrue(SyncStub.posts[0]["final"])

    def run_export_with(self, units: list) -> int:
        self.report.write_text(json.dumps({"units": units}), encoding="utf-8")
        return self.run_export()

    def test_broken_reports_cannot_empty_a_project(self) -> None:
        SyncStub.state = {f"{i:032x}": {"id": f"{i:032x}", "unit": "0" * 16, "size": 4, "matched": 0, "fingerprint": "0" * 16}
                          for i in range(10)}
        for units in ([], [{"name": "a.o", "functions": [{"name": "only", "size": "4"}]}]):
            with self.subTest(units=len(units)):
                self.assertEqual(self.run_export_with(units), 1)
        self.assertEqual(SyncStub.posts, [])

    def test_tracked_dirty_worktree_is_refused(self) -> None:
        self.report.write_text('{"units": []}', encoding="utf-8")
        self.git("add", "objdiff.json")
        self.git("commit", "-qm", "report")
        self.manifest.write_text(self.manifest.read_text(encoding="utf-8") + "# changed\n", encoding="utf-8")
        with contextlib.chdir(self.root):
            self.assertEqual(export.main(["--manifest", str(self.manifest), "--dry-run"]), 1)

    def test_size_and_identifiers_follow_protocol(self) -> None:
        rows = export.build_functions({"units": [{"name": "u", "functions": [{"name": "s", "size": "64"}]}]}, "v1", {})
        self.assertEqual(rows[0]["size"], 64)
        self.assertFalse(rows[0]["matched"])
        self.assertEqual(rows[0]["id"], __import__("hashlib").sha256(b"v1\0u\0s").hexdigest()[:32])


if __name__ == "__main__":
    unittest.main()
