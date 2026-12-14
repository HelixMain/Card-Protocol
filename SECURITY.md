# Security audit — card-protocol

**Scope:** this repository only (`card-protocol`; GitHub remote
`HelixMain/Card-Protocol`). **Last run:** 2026-12-14 (dependency split and fixture proof added).

Three checks, all reproducible from a clean checkout.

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

**Result 2026-12-14 (re-run after the fix below): PASS.** 45 files scanned
(tracked + untracked, git-ignored skipped), 0 unexpected hits, 0 stale
allow-list entries. 16 secret-shaped hits are allow-listed, in four files only,
each printed on every run:

| File | Kind | Why it is there |
|---|---|---|
| `conformance/providers/cases.json` | `sk-` (2), `sk_live_` (2), `Bearer` (1) | negative fixtures: the validator must reject them |
| `conformance/providers/collect_ts.js` | `AKIA…`, `Bearer`, PEM, `sk-` (4) | the parity collector names the shapes it probes |
| `conformance/check_provider_parity.py` | `AKIA…`, `Bearer`, PEM, `sk-` (4) | same, Python side |
| `implementations/typescript/src/tests/provider-ports.test.ts` | `AKIA…`, PEM, `sk_live_` (3) | negative fixtures: a secret pasted as a reference |

Allow-list rules: keyed by exact `(path, kind)` with a cap, never by directory,
every allowed hit printed on every run, and a stale entry fails the scan. A key
pasted into spec, schema, source or docs has no entry and fails immediately.

**Fixed 2026-12-14, a false PASS.** The scanner read `git ls-files`, so a new
file was invisible until it was committed: a PASS was reported for a commit
whose test file failed the scan the moment it became tracked. The scanner now
reads `git ls-files --cached --others --exclude-standard`, so untracked but
non-ignored files are scanned too, and `src/tests/scan-guard.test.ts` fails the
suite if the scan is red or if the number of files it sees differs from what git
reports. The shaped strings that test holds are built from parts at runtime and
need no allow-list entry: a file that exists to hold secret shapes must never be
allow-listed, or the next real key in it inherits the exemption.

Not covered: git history (working tree only) and hosted secret-scanning
integrations. If history matters, scan it with `gitleaks` or `trufflehog`
before any public launch; that is a user decision, not done here.

## 2. Fixtures prove themselves against the validator

A scan answers "is there a secret in this repo". It does not answer "would a
stranger copying our example get a working, dangerous value". So the fixtures
also run through the runtime tools:

```bash
npm test --prefix implementations/typescript   # credential-fixtures.test.ts
```

`src/tests/credential-fixtures.test.ts` asserts, for every published example:

- every `cred://` reference in `conformance/fixtures/*.json`,
  `conformance/providers/replacement.json` and `manifest.example.json` is
  accepted by `validateCredentialRef` (the same check an adapter runs at load
  time), so no example is valid-looking but broken;
- `findSecretMaterial` over each of those documents returns nothing, so no
  example carries a literal key, token or PEM block anywhere, not just in a
  `credential_ref` field;
- the tiered fixture's whole `ports` map passes `validatePorts`;
- in `cases.json`, the `valid` and `invalid` lists agree with the validator, and
  every refused reference in the file is the input of a case whose expected
  result is a refusal. A negative fixture cannot silently become a positive one.

**Result 2026-12-14: PASS**, 5 tests, 0 failures.

Two publishing guards use the same predicate: `emitCardMd(card, changelog,
{checkSecrets: true})` throws rather than rendering a secret-shaped card, and
`card-verify --secrets` exits 4 instead of reporting a verified document. Both
are opt-in, because a renderer that refuses unusual input cannot round-trip the
card it was handed.

## 3. Dependencies

```bash
npm audit --prefix implementations/typescript
npm ls --all --prefix implementations/typescript
```

**TypeScript (`@card-protocol/core`):** 4 declared dev dependencies
(`ajv`, `ajv-formats`, `typescript`, `@types/node`), no production
dependencies, so a consumer installs nothing from us.

```bash
npm audit --prefix implementations/typescript            # everything
npm audit --omit=dev --prefix implementations/typescript # production only
```

| Scope | Advisories | info | low | moderate | high | critical |
|---|---|---|---|---|---|---|
| Production (`--omit=dev`) | 0 | 0 | 0 | 0 | 0 | 0 |
| Development | 0 | 0 | 0 | 0 | 0 | 0 |

Both commands print `found 0 vulnerabilities`. Nothing to fix, therefore no
version bump and no `overrides` entry: an override that silences an advisory
without a real upgrade is how a papered-over hole looks, and this repo has no
advisory to silence. When one appears, the fix goes in as a failing test plus a
real range bump, or it is reported here as unfixed.

**Python (`implementations/python`, `conformance/`):** standard library only.
Verified by AST import scan: no non-stdlib imports outside the repo's own
modules (`canonical`, `tiers`, `provider_ports`). Nothing to audit, nothing to
pin.

**Runtime surface:** the core has no network, filesystem or process access. It
hashes, validates and renders strings. The one dependency used at test time
(ajv) validates the JSON Schemas; production callers can skip it and use the
hand-written validators.

The entry points and what each one checks before it acts are in
[API-SURFACE.md](API-SURFACE.md).

## Re-run cadence

Run the secret scan before every push sync and after adding fixtures; run
`npm audit` after any dependency change. Both are cheap and offline-safe except
`npm audit`, which needs the registry.
