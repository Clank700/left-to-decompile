#!/usr/bin/env python3
"""Validate an LTD manifest and optional exporter dry-run JSON."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from export import ExportError, load_manifest, read_fingerprints, resolve_path, validate_report_body


def validate_dry_run(path: Path) -> int:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ExportError(f"cannot read dry-run report {path}: {exc}") from exc
    reports = value if isinstance(value, list) else [value]
    if not reports:
        raise ExportError("dry-run report must contain at least one final chunk")
    for i, body in enumerate(reports):
        if not isinstance(body, dict):
            raise ExportError(f"dry-run chunk {i + 1} must be an object")
        validate_report_body(body)
        if body["final"] != (i == len(reports) - 1):
            raise ExportError("final must be true only on the last chunk")
        if i and any(body[k] != reports[0][k] for k in ("schema", "target", "revision", "committed_at")):
            raise ExportError("all chunks must share schema, target, revision, and committed_at")
    return len(reports)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", nargs="?", default=".ltd/manifest.toml")
    parser.add_argument("--dry-run-report", help="JSON output produced by export.py --dry-run")
    args = parser.parse_args(argv)
    try:
        manifest_path = Path(args.manifest).resolve()
        manifest = load_manifest(manifest_path)
        fingerprints = manifest.get("fingerprints")
        if isinstance(fingerprints, str):
            read_fingerprints(resolve_path(manifest_path, fingerprints))
        if args.dry_run_report:
            count = validate_dry_run(Path(args.dry_run_report))
            print(f"valid manifest and {count} report chunk(s)")
        else:
            print("valid LTD manifest")
    except (ExportError, ValueError) as exc:
        print(f"validate: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
