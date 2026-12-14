# CARD.md Protocol — `business-card/0.2`

The open standard for versioned, hash-chained, agent-readable business identity cards.

A card is the complete business with no platform dependencies — the way a soul file is the person. Every downstream artifact (agents, sites, campaigns, receipts) is compiled from the card and stamped with its version and acting hash. When the business changes, the card mutates through an owner-confirmation queue, the hash chain records it, and every bound agent reloads on `acting_hash`.

This repo holds the **protocol**, not any company's implementation of it. Company builders (e.g. HelixMain) consume this repo and build on top.

## Contents

| Path | What |
|---|---|
| `spec/business-card-spec.md` | The standard: frontmatter, Acting layer, Sound, canonicalization, versioning, mutation, conformance |
| `spec/tier-annex-0.2.md` | Public / authorized / owner tiers, envelope, networks, infrastructure |
| `spec/provider-ports-0.2.md` | Provider ports: manifest, capabilities, auth kinds, credential references, error taxonomy |
| `spec/migration-0.2-draft-to-versioned.md` | Migrating a 0.1 draft compiler output to 0.2 |
| `spec/errata.md` | Resolved 0.1 ambiguities, with the 0.2 resolution for each |
| `schema/business-card.schema.json` | JSON Schema for the card JSON (validators, codegen) |
| `schema/provider-manifest.schema.json` | What an adapter declares; keeps provider fields out of the card |
| `schema/credential-ref.schema.json` | Reference-only credential token (`cred://…`) |
| `schema/provider-error.schema.json` | Six-code normalized error envelope |
| `implementations/typescript/` | Canonicalization, hash chain, CARD.md emitter / parser / verifier, tier views, provider ports, tests (`@card-protocol/core`) |
| `implementations/python/` | Canonical JSON, tier views and provider ports (byte-identical with TypeScript) |
| `conformance/fixtures/` | Minimal and tiered card fixtures for cross-implementation checks |
| `conformance/vectors/` | 17 golden canonical JSON + SHA-256 vectors |
| `conformance/providers/` | Provider surface and replacement cases, shared by both implementations |
| `conformance/scan_secrets.py` | Repo-wide secret scan (tracked files, allow-listed fixtures only) |
| `SECURITY.md` | Secret scan, fixture credential proof, dependency audit |
| `API-SURFACE.md` | Every exported entry point (parse, emit, verify, canonicalize, tiers) with what it validates first, plus known gaps |

## The rules, briefly

- `format: business-card/0.2` (current normative version; the emitter writes 0.2, and the parser still accepts legacy `business-card/0.1` cards on read). Frontmatter carries `version`, `previous_hash`, `hash`, `acting_hash`, `status` (`draft` | `owner-confirmed` | `live`).
- The Acting layer (Identity, Voice, Sound, Offer, Operations, Policy, Handoff, Knowledge) is quotable; its seven JSON keys are what `acting_hash` covers. `field_provenance` records where claims came from, so it is metadata and stays out of `acting_hash`. The Appendix is not quotable.
- Real SHA-256 `hash` and `acting_hash`. `pending` is never a hash.
- Canonicalization: strip `hash` and `_`-prefixed fields → normalize integral floats → prune empty arrays/objects bottom-up → sort keys → compact JSON. Every implementation must produce byte-identical bytes.
- Draft cards are untrusted. Null price stays null — refuse and hand off, never invent.
- Mutations mint a new version and preserve the hash chain. Inferred data never overwrites owner-confirmed data.
- Sound assets live in `voice.sonic` as content hashes with honest states (`staged` → `ready` → `retired`). State is derived: `ready` only when `asset_ref` is set. A voice agent may play `ready` only.
- `ports` binds capability ports to provider adapters by reference: provider id, version, capability subset, `cred://` credential reference. No provider-specific fields, no secrets, and not part of `acting_hash`.
- `format` is the standard (`business-card/0.2`); `version` is this company's revision. Major bumps break, minor bumps only add optional fields, and an unchanged card keeps its canonical bytes.

## Conformance

A file claiming `business-card/0.2` must carry real hashes, keep section order, record sound assets as content hashes with honest states, round-trip Markdown↔JSON losslessly under the canonicalization rules, and never place Appendix content where an agent could quote it as fact. Legacy `business-card/0.1` cards remain readable, but new cards are written as 0.2.

```bash
npm ci --prefix implementations/typescript        # pinned install from the committed lockfile
npm test --prefix implementations/typescript   # round-trip, hash, schema, tiers, provider ports
python3 conformance/check_tier_parity.py        # TS vs Python tier bytes
python3 conformance/check_provider_parity.py    # TS vs Python provider surface
python3 conformance/vectors/generate_canonical.py --check
python3 conformance/scan_secrets.py             # repo-wide secret shapes
```

One document, checked:

```bash
npm install --prefix implementations/typescript   # or npm ci for a pinned install
npm run build --prefix implementations/typescript # npm install does not compile: dist/ is built here
node implementations/typescript/dist/cli.js CARD.md
```

`card-verify` returns 0 verified, 1 integrity failure, 2 unreadable document,
3 usage error, 4 secret-shaped content with `--secrets`. It wraps
`verifyCardMd`, so it has no parser of its own. The full table is in
[API-SURFACE.md](API-SURFACE.md).

## License

MIT. The standard wins by adoption.
