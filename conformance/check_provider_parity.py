#!/usr/bin/env python3
"""provider-ports exit proof: TS and Python agree on every conformance case.

Runs the shared case file (conformance/providers/cases.json) through both
implementations and compares the full answers, including error messages and
secret-scan paths. Also asserts the expected pass/fail of each case, so the
two implementations cannot agree on being wrong.

Usage: python3 conformance/check_provider_parity.py
Exit non-zero on any mismatch.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TS = ROOT / "implementations" / "typescript"
PY = ROOT / "implementations" / "python"
CASES = ROOT / "conformance" / "providers" / "cases.json"
COLLECT = ROOT / "conformance" / "providers" / "collect_ts.js"
EXAMPLE = ROOT / "conformance" / "providers" / "manifest.example.json"
REPLACEMENT = ROOT / "conformance" / "providers" / "replacement.json"
ROTATION = ROOT / "conformance" / "providers" / "rotation.json"

PROBE_STRINGS = [
    "sk-proj-abcdefghijklmnop1234",
    "haircut, coffee",
    "Bearer abcdef123456",
    "-----BEGIN RSA PRIVATE KEY-----",
    "AKIAABCDEFGHIJKLMNOP",
]


def _resolve_manifests(case, fixtures):
    return {
        provider_id: fixtures["manifests"][key]
        for provider_id, key in (case.get("manifests") or {}).items()
    }


def _resolve_entries(case, fixtures, contract_hash):
    pins = case.get("pin_from") or {}
    entries = []
    for entry in case.get("entries") or []:
        copy = dict(entry)
        if copy.get("id") in pins:
            copy["manifest_hash"] = contract_hash(fixtures["manifests"][pins[copy["id"]]])
        entries.append(copy)
    return entries


def _project(result):
    if result["ok"]:
        return {
            "ok": True,
            "selected": result["provider"]["id"],
            "code": None,
            "retryable": None,
            "skipped": len(result["reasons"]),
            "reasonCodes": [r["code"] for r in result["reasons"]],
            "detailsPresent": all(bool(r.get("detail")) for r in result["reasons"]),
            "hasMessage": None,
        }
    return {
        "ok": False,
        "selected": None,
        "code": result["error"]["code"],
        "retryable": result["error"]["retryable"],
        "skipped": len(result["reasons"]),
        "reasonCodes": [r["code"] for r in result["reasons"]],
        "detailsPresent": all(bool(r.get("detail")) for r in result["reasons"]),
        "hasMessage": bool(result["error"].get("message")),
    }


def section(name: str, ok: bool) -> bool:
    print(f"{name:34s} {'PASS' if ok else 'FAIL'}")
    return ok


def main() -> int:
    cases = json.loads(CASES.read_text())
    example = json.loads(EXAMPLE.read_text())
    replacement = json.loads(REPLACEMENT.read_text())
    rotation = json.loads(ROTATION.read_text())

    subprocess.run(["npm", "run", "build"], cwd=TS, check=True, capture_output=True)
    proc = subprocess.run(
        ["node", str(COLLECT)], cwd=ROOT, check=True, capture_output=True, text=True
    )
    ts = json.loads(proc.stdout)

    sys.path.insert(0, str(PY))
    from provider_ports import (  # noqa: E402
        find_secret_material,
        manifest_contract_hash,
        normalize_provider_error,
        secret_kind,
        resolve_credential_rotation,
        select_provider,
        validate_credential_ref,
        validate_ports,
        validate_provider_manifest,
        validate_rotation_binding,
    )

    def ref_of(case):
        """Rotation fixtures may hold ref_parts, so no secret literal is committed."""
        return case["ref"] if "ref" in case else "".join(case.get("ref_parts") or [])

    ref_values = [c["value"] for c in cases["credential_refs"]["valid"]] + [
        c["value"] for c in cases["credential_refs"]["invalid"]
    ]
    manifest_docs = (
        list(cases["manifests"]["valid"])
        + [c["manifest"] for c in cases["manifests"]["invalid"]]
        + [example]
    )
    ports_docs = list(cases["ports"]["valid"]) + [
        c["ports"] for c in cases["ports"]["invalid"]
    ]

    py = {
        "refs": [validate_credential_ref(ref) for ref in ref_values],
        "manifests": [validate_provider_manifest(m) for m in manifest_docs],
        "ports": [validate_ports(p) for p in ports_docs],
        "errors": [normalize_provider_error(c["input"]) for c in cases["errors"]],
        "secretPaths": [
            find_secret_material(c["ports"]) for c in cases["ports"]["invalid"]
        ]
        + [
            find_secret_material(c["manifest"])
            for c in cases["manifests"]["invalid"]
        ],
        "secretKinds": [secret_kind(v) for v in PROBE_STRINGS],
        "rotation": [
            resolve_credential_rotation(ref_of(c), c["slot"], c["now"])
            for c in rotation["cases"]
        ],
        "rotationBindings": [
            validate_rotation_binding(ref_of(c), c["manifest"])
            for c in rotation["bindings"]
        ],
        "replacement": [
            _project(
                select_provider(
                    case["port"],
                    case["required"],
                    _resolve_entries(case, replacement, manifest_contract_hash),
                    _resolve_manifests(case, replacement),
                )
            )
            for case in replacement["cases"]
        ],
    }

    ok = True
    counts = {}

    refs_expected = [True] * len(cases["credential_refs"]["valid"]) + [
        False
    ] * len(cases["credential_refs"]["invalid"])
    ok &= section(
        "credential references (accept/reject)",
        [r["ok"] for r in py["refs"]] == refs_expected,
    )
    counts["credential_refs"] = len(refs_expected)

    manifests_expected = [True] * len(cases["manifests"]["valid"]) + [
        False
    ] * len(cases["manifests"]["invalid"]) + [True]
    ok &= section(
        "provider manifests (valid/invalid)",
        [m["ok"] for m in py["manifests"]] == manifests_expected,
    )
    counts["manifests"] = len(manifests_expected)

    ports_expected = [True] * len(cases["ports"]["valid"]) + [
        False
    ] * len(cases["ports"]["invalid"])
    ok &= section(
        "card port bindings (valid/invalid)",
        [p["ok"] for p in py["ports"]] == ports_expected,
    )
    counts["ports"] = len(ports_expected)

    errors_expected = [c["expect"] for c in cases["errors"]]
    ok &= section("error taxonomy (six codes)", py["errors"] == errors_expected)
    counts["errors"] = len(errors_expected)

    rotation_ok = True
    for case, got in zip(rotation["cases"], py["rotation"]):
        expect = case["expect"]
        for key, want in expect.items():
            if got.get(key) != want:
                rotation_ok = False
                print(f"  rotation case '{case['name']}': {key} python={got.get(key)!r} expected={want!r}")
        if expect.get("ok") is False:
            rotation_ok &= got.get("retryable") is False
            rotation_ok &= got.get("detail") not in (None, "")
    ok &= section("credential rotation (resolve/refuse)", rotation_ok)
    counts["rotation"] = len(rotation["cases"])

    bindings_ok = True
    for case, got in zip(rotation["bindings"], py["rotationBindings"]):
        if got != case["expect"]:
            bindings_ok = False
            print(f"  binding case '{case['name']}': python={got!r} expected={case['expect']!r}")
    ok &= section("rotation bindings (kid pinning)", bindings_ok)
    counts["rotationBindings"] = len(rotation["bindings"])

    replacement_docs = json.loads(REPLACEMENT.read_text())
    replacement_ok = True
    for case, got in zip(replacement_docs["cases"], py["replacement"]):
        expect = case["expect"]
        if got["ok"] != expect["ok"]:
            replacement_ok = False
        elif expect["ok"]:
            replacement_ok &= got["selected"] == expect["selected"]
            replacement_ok &= got["skipped"] == expect.get("skipped", 0)
        else:
            replacement_ok &= got["code"] == expect["code"]
            replacement_ok &= got["retryable"] == expect["retryable"]
            replacement_ok &= got["hasMessage"] is True
        replacement_ok &= got["detailsPresent"] is True
    ok &= section(
        "provider replacement (swap/refuse)",
        replacement_ok and py["replacement"] == ts["replacement"],
    )
    counts["replacement"] = len(replacement_docs["cases"])

    ok &= section("secret scan finds inline keys", py["secretPaths"] == ts["secretPaths"])
    ok &= section("secret classifier agrees", py["secretKinds"] == ts["secretKinds"])

    for key in (
        "refs",
        "manifests",
        "ports",
        "errors",
        "rotation",
        "rotationBindings",
        "replacement",
        "secretPaths",
        "secretKinds",
    ):
        if py[key] != ts[key]:
            ok = False
            print(f"\nMISMATCH in {key}:")
            for i, (a, b) in enumerate(zip(py[key], ts[key])):
                if a != b:
                    print(f"  case {i}: python={a!r} typescript={b!r}")

    print("cases:", ", ".join(f"{k}={v}" for k, v in counts.items()))
    print("PROVIDER PARITY:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
