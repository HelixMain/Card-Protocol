# Security audit — card-protocol

**Scope:** this repository only (`card-protocol`; GitHub remote
`HelixMain/Card-Protocol`). **Last run:** 2026-12-14.

Two checks, both reproducible from a clean checkout.

## 1. Secret scan

```bash
python3 conformance/scan_secrets.py          # human summary, exit 1 on a hit
python3 conformance/scan_secrets.py --json   # machine readable
```

The scanner reads every tracked file (`git ls-files`, binary types skipped) and
applies the same secret shapes the runtime validator rejects: PEM private keys,
`sk-`, `sk_live_`/`sk_test_`, `AKIA…`, `ghp_…`, `xox?-`, `AIza…`, JWT, `Bearer`,
`Basic`, `AccountKey=`. Patterns come from `implementations/python/provider_ports.py`,
so a shape the core rejects is a shape the repo may not contain.

**Result 2026-12-14: PASS.** 39 tracked files scanned, 0 unexpected hits. 15
secret-shaped hits are allow-listed, in four files only, each already reported
on every run:

| File | Kind | Why it is there |
|---|---|---|
| `conformance/providers/cases.json` | `sk-`, `sk_live_`, `Bearer` | negative fixtures: the validator must reject them |
| `conformance/providers/collect_ts.js` | probe list | the parity collector names what it probes |
| `conformance/check_provider_parity.py` | probe list | same, Python side |
| `implementations/typescript/src/tests/provider-ports.test.ts` | `sk_live_`, `AKIA…`, PEM | negative fixtures |

Allow-list rules: keyed by exact `(path, kind)` with a cap, never by directory,
every allowed hit printed on every run, and a stale entry fails the scan. A key
pasted into spec, schema, source or docs has no entry and fails immediately.

Not covered: git history (working tree only) and hosted secret-scanning
integrations. If history matters, scan it with `gitleaks` or `trufflehog`
before any public launch; that is a user decision, not done here.

## 2. Dependencies

```bash
npm audit --prefix implementations/typescript
npm ls --all --prefix implementations/typescript
```

**TypeScript (`@card-protocol/core`):** 4 packages, 1 production, 3 development
(`ajv`, `ajv-formats`, `typescript`, `@types/node`). `npm audit` reports
**0 vulnerabilities** (0 info, low, moderate, high, critical), 3 dependencies
in the audit tree.

**Python (`implementations/python`, `conformance/`):** standard library only.
Verified by AST import scan: no non-stdlib imports outside the repo's own
modules (`canonical`, `tiers`, `provider_ports`). Nothing to audit, nothing to
pin.

**Runtime surface:** the core has no network, filesystem or process access. It
hashes, validates and renders strings. The one dependency used at test time
(ajv) validates the JSON Schemas; production callers can skip it and use the
hand-written validators.

## Re-run cadence

Run the secret scan before every push sync and after adding fixtures; run
`npm audit` after any dependency change. Both are cheap and offline-safe except
`npm audit`, which needs the registry.
