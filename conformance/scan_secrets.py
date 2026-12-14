#!/usr/bin/env python3
"""Repo-wide secret scan (master checklist §13, card-protocol side).

Scans every file a reader can see (tracked, plus untracked and not
git-ignored) for secret shapes, not just credential references:
PEM private keys, provider key prefixes, JWTs, bearer/basic blobs, Azure
account keys. Uses the same patterns as the runtime validator
(implementations/python/provider_ports.py) so a shape that the core rejects
is also a shape the repo must not contain.

Deliberate negative fixtures are allow-listed by exact path, pattern and
count: an allow-list entry that no longer matches fails the scan, so the
allow-list cannot rot into a blanket exemption.

Usage:
  python3 conformance/scan_secrets.py            # scan, human summary
  python3 conformance/scan_secrets.py --json     # machine readable
Exit non-zero on any unexpected hit.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "implementations" / "python"))

from provider_ports import SECRET_PATTERNS  # noqa: E402

#: The only places a secret-shaped string may appear, because the test is
#: about rejecting it. Keyed by (path, kind) with a cap; every allowed hit is
#: still reported on every run, so nothing is silently exempted. A real key
#: pasted into source, spec, schema or docs has no entry and fails the scan.
ALLOWED = {
    # Negative fixtures: the credential-ref validator must reject a literal key.
    ("conformance/providers/cases.json", "sk-prefixed-key"): (
        4,
        "negative fixture: a literal sk- key must be rejected as a reference",
    ),
    ("conformance/providers/cases.json", "stripe-secret-key"): (
        4,
        "negative fixture: secret material in the slot segment",
    ),
    ("conformance/providers/cases.json", "bearer-token"): (
        3,
        "negative fixture: a bearer token pasted as a reference",
    ),
    # Probe lists in the scanners and validators: the shapes they detect.
    ("conformance/providers/collect_ts.js", "sk-prefixed-key"): (3, "probe list"),
    ("conformance/providers/collect_ts.js", "bearer-token"): (3, "probe list"),
    ("conformance/providers/collect_ts.js", "pem-private-key"): (3, "probe list"),
    ("conformance/providers/collect_ts.js", "aws-access-key-id"): (3, "probe list"),
    ("conformance/check_provider_parity.py", "sk-prefixed-key"): (3, "probe list"),
    ("conformance/check_provider_parity.py", "bearer-token"): (3, "probe list"),
    ("conformance/check_provider_parity.py", "pem-private-key"): (3, "probe list"),
    ("conformance/check_provider_parity.py", "aws-access-key-id"): (3, "probe list"),
    ("implementations/typescript/src/tests/provider-ports.test.ts", "stripe-secret-key"): (
        3,
        "negative fixture: inline api_key must be reported by the secret scan",
    ),
    ("implementations/typescript/src/tests/provider-ports.test.ts", "aws-access-key-id"): (
        3,
        "negative fixture: secret-shaped segment in a credential reference",
    ),
    ("implementations/typescript/src/tests/provider-ports.test.ts", "pem-private-key"): (
        3,
        "negative fixture: PEM header pasted into a reference",
    ),
}

BINARY_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip")


def repo_files() -> list[str]:
    """Every file in the working tree except git-ignored ones.

    `git ls-files` alone sees only the index, so a new file passes the scan
    right up to the moment it is committed and then fails it. Including
    untracked, non-ignored files closes that blind spot: the gate now measures
    what a reader gets, not what git has already staged.
    """
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return sorted({rel for rel in out.split("\0") if rel})


def scan_file(path: Path) -> list[tuple[str, int, str]]:
    """Return (kind, line_number, line) for secret-shaped hits in one file."""
    try:
        raw = path.read_bytes()
    except OSError:
        return []
    if b"\x00" in raw:
        return []
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return []
    hits = []
    for number, line in enumerate(text.splitlines(), 1):
        for pattern, kind in SECRET_PATTERNS:
            if pattern.search(line):
                hits.append((kind, number, line.strip()[:160]))
                break
    return hits


def main() -> int:
    as_json = "--json" in sys.argv
    allowed = ALLOWED

    found: dict[tuple[str, str], list[int]] = {}
    files = repo_files()
    for rel in files:
        path = ROOT / rel
        if path.suffix.lower() in BINARY_SUFFIXES:
            continue
        for kind, number, line in scan_file(path):
            found.setdefault((rel, kind), []).append(number)

    unexpected = []
    used_allow = []
    for (rel, kind), lines in sorted(found.items()):
        entry = allowed.get((rel, kind))
        if entry is not None:
            budget, reason = entry
            if len(lines) > budget:
                unexpected.append(
                    {
                        "path": rel,
                        "kind": kind,
                        "lines": lines,
                        "why": f"allow-list permits at most {budget}, found {len(lines)}",
                    }
                )
            else:
                used_allow.append((rel, kind, reason))
            continue
        unexpected.append({"path": rel, "kind": kind, "lines": lines, "why": "not allow-listed"})

    used_keys = {(p, k) for (p, k, _reason) in used_allow}
    stale_allow = [
        {"path": p, "kind": k, "why": "allow-list entry no longer matches any hit"}
        for (p, k) in sorted(allowed)
        if (p, k) not in used_keys
    ]

    result = {
        "files_scanned": len(files),
        "allowed_hits": [
            {"path": p, "kind": k, "lines": found.get((p, k), []), "reason": reason}
            for (p, k, reason) in sorted(used_allow)
        ],
        "unexpected": unexpected,
        "stale_allowlist": stale_allow,
        "ok": not unexpected and not stale_allow,
    }

    if as_json:
        print(json.dumps(result, indent=1))
        return 0 if result["ok"] else 1

    print(f"files scanned (tracked + untracked, ignored skipped): {result['files_scanned']}")
    for hit in result["allowed_hits"]:
        print(f"  allowed  {hit['path']}:{hit['lines']} ({hit['kind']}) - {hit['reason']}")
    for hit in unexpected:
        print(f"  UNEXPECTED {hit['path']}:{hit['lines']} ({hit['kind']}) - {hit['why']}")
    for hit in stale_allow:
        print(f"  STALE ALLOW-LIST {hit['path']} ({hit['kind']})")
    print("SECRET SCAN:", "PASS" if result["ok"] else "FAIL")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
