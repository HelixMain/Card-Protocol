# Migration — `business-card/0.1` draft → `business-card/0.2` versioned

**Status:** draft standard · 2026-12-14 (companion to `spec/business-card-spec.md`)
**Audience:** any compiler or reader that still speaks the 0.1 draft, including
the HelixMain/OMO compiler and its `dna-foundry/compiled/*/CARD.md` output.

## What changed

0.1 was a working draft: one blob of fields, an acting layer defined three
ways, placeholder hashes, and `@1`-suffixed machine anchors. 0.2 is the
versioned form: fixed section order, a seven-key acting layer, real hashes,
tiers, and a provider port surface. The errata that forced the split are
recorded in `spec/tier-annex-0.2.md` §15 (R1–R5).

| Area | 0.1 draft | 0.2 versioned | Why |
|---|---|---|---|
| Format claim | `business-card/0.1` | `business-card/0.2` | Versioned contract, tier annex applies |
| Acting layer | prose sections 1–9 vs seven JSON keys | exactly seven JSON keys: `identity`, `voice`, `offerings`, `operations`, `policies`, `handoff`, `knowledge` | A pin must be computable, not arguable (R1) |
| `acting_hash` | present, scope unclear | SHA-256 of those seven keys only | Agents reload on one stable value |
| Hashes | `pending` allowed in practice | `hash` and `acting_hash` are real 64-hex, `pending` is never a hash | Verification means verification |
| Identity | `machine:identity_value@1` anchors | Identity bullet labels (`**Name:**`, `**Pitch:**`, …) carry the fields; `tagline` is the blockquote under the H1 | One source per field (R2) |
| Offer/Policy/Knowledge | `machine:<tag>@1` | plain `machine:offering`, `machine:policy`, `machine:knowledge` | Tag suffix carried no meaning |
| JSON names | mixed singular/plural | `offerings`, `policies`, `field_provenance` (canonical JSON names) | Code and prose agree (R2) |
| Tiers | none | `public` / `authorized` / `owner`, derived, hashed | Customer agents must not read operator fields |
| Provider/port needs | free-form fields | `ports` references + manifest + error taxonomy | Provider independence (`spec/provider-ports-0.2.md`) |
| Sound assets | ad hoc | content hashes with `staged` → `ready` → `retired` | A voice agent may only play `ready` |

## Frontmatter, before and after

```yaml
# 0.1 draft
format: business-card/0.1
id: dna_c1640d90
version: 4
previous_version: 3
previous_hash: sha256:<hex>
hash: sha256:<hex>
acting_hash: sha256:<hex>
organization_id: org_demo0001
status: draft
updated: 2026-10-04T05:43:46.741213+00:00
```

```yaml
# 0.2 versioned
format: business-card/0.2
id: dna_c1640d90
version: 4
previous_version: 3
previous_hash: sha256:<hex>
hash: sha256:<hex>
acting_hash: sha256:<hex>
organization_id: org_demo0001
status: draft
updated: 2026-10-04T05:43:46.741213+00:00
```

The frontmatter shape barely moves. The content and the hashes do.

## Steps

1. **Claim the format.** Set `format: business-card/0.2`. `format` is
   frontmatter-only (R5): never add it to the card JSON, never hash it.
2. **Convert the Identity section.** Keep the bullet lines. Drop the
   `identity_value@1` anchors; 0.2 readers do not need them, and a stale anchor
   next to an edited bullet is a contradiction waiting to be quoted.
   Label mapping: `Name`→`name`, `Pitch`→`elevator_pitch`, `Tagline`→ blockquote
   under the H1, `Values`→`values`, `Address`→`location`, `Source`→`website`.
3. **Convert the other anchors.** `machine:offering@1` → `machine:offering`,
   same for `policy` and `knowledge`. Payloads keep their JSON shape.
4. **Remove placeholder hashes.** No `pending`, no `""`, no `null` for `hash`
   or `acting_hash`. Recompute both from the migrated JSON (below).
5. **Fix the acting scope.** `acting_hash` covers the seven keys only.
   `field_provenance` and `ports` are metadata and stay out of it.
6. **Add tiers.** Derive `public`/`authorized`/`owner` views and publish
   `tier_hashes` alongside the card (they are derived, never stored in the card
   hash; annex §6 decision record).
7. **Decide the ports.** Optional in 0.2. If the business has provider needs,
   add `ports` with references only, and give each adapter a
   `provider-manifest/0.2`. If not, omit the key: an empty `ports` object is
   valid but pointless.
8. **Record the change.** Bump the card `version`, set `previous_hash`, append
   one changelog line. Migrating the *standard* is not a business change: if
   only the format claim moved, keep the version and say so in the changelog.

## Recompute and verify

```bash
# TypeScript: parse, re-emit, verify the chain
node -e '
const fs=require("fs");
const {parseCardMd}=require("./implementations/typescript/dist/card-md-parse.js");
const {emitCardMd}=require("./implementations/typescript/dist/card-md.js");
const md=fs.readFileSync(process.argv[1],"utf8");
const {card,changelog}=parseCardMd(md);
fs.writeFileSync(process.argv[1]+".0.2.md", emitCardMd({...card}, changelog||[]));
' path/to/CARD.md
```

Then run the gates:

```bash
npm test --prefix implementations/typescript   # round-trip, hash, schema, tiers, ports
python3 conformance/check_tier_parity.py        # TS vs Python tier bytes
python3 conformance/check_provider_parity.py    # TS vs Python provider surface
python3 conformance/vectors/generate_canonical.py --check
```

A migrated card is done when: it parses, re-emits byte-identically, its stored
`hash`/`acting_hash` verify, its `tier_hashes` verify, and no reader needs 0.1
anchors to find a field.

## Reader compatibility

| Reader | 0.1 card | 0.2 card |
|---|---|---|
| 0.1-only reader | reads (legacy) | MUST fail closed: unknown format |
| 0.2 reader | reads as legacy, `identity_value` anchors ignored, bullets authoritative | reads fully |

0.2 readers branch on the frontmatter `format` and never guess. A reader that
"tries" 0.2 parsing on a malformed file is not conformant: fail closed, name the
format, stop.

## Contract diff: OMO compiler output (read-only check, 2026-12-14)

The HelixMain/OMO compiler emits `format: business-card/0.1` with
`@1`-suffixed machine anchors (`OMO/dna-foundry/compiled/*/CARD.md`). All four
compiled cards were copied to a scratch directory and read, never edited.

Result after this revision of the reader:

| Compiled card | Format | `verifyCardMd` |
|---|---|---|
| `dna_1538e24d_v3` | 0.1 | passes: hash + acting_hash verified |
| `dna_c1640d90_v1` | 0.1 | passes |
| `dna_c1640d90_v3` | 0.1 | passes |
| `dna_c1640d90_v4` | 0.1 | passes |

Three contract diffs remain, reported to Bino rather than edited here:

1. **Format claim.** Output says 0.1; the standard says 0.2. Consumers that
   branch on `format` take the legacy path for fresh compiles.
2. **Operations label.** v4 writes `**Channel:** phone` with a
   `machine:channel@1` anchor. The 0.2 grammar is `**Channels:** phone`. A
   strict reader loses `operations.channels` and then fails the acting-hash
   check on a card that is actually correct. This reader tolerates the
   singular form; the compiler should emit the plural form.
3. **Anchor suffixes.** `@1` suffixes are not emitted by the 0.2 emitter. A
   0.2 consumer that expects plain tags must ignore the suffix; ours does.

Cheap fixes on the OMO side, in order: claim `business-card/0.2`, emit
`**Channels:**`, drop the `@1` suffixes.

No card-protocol schema change is needed for any of them. The reader-side
tolerance added here (repeated `Don't` bullets accumulate, singular `Channel`
accepted, `@1` suffixes accepted, `identity_value` anchors fill only fields a
card does not carry as bullets) is documented in `card-md-parse.ts` and covered
by tests, so it cannot quietly become a second grammar.
