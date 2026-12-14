# Business Card — `business-card/0.2`

**Status:** draft standard · 2026-10-05
**Supersedes:** `business-card/0.1`; which superseded the `BUSINESS.md` / `dna-card` contract.

## The product

The card is the product. `CARD.md` is the file any agent reads cold — the way a soul file is the person. It mutates with the company. It is not a brochure.

File: `CARD.md` at the company root. Agents also accept `business-card.md`.

## Read rules

1. Read the frontmatter first. If `status` is `draft`, treat every field without `owner-confirmed` as untrusted. Do not invent the missing ones.
2. Quote only the Acting layer. The Appendix is for humans and planners. Never speak SWOT, competitor guesses, personas, or staged audio in a reply.
3. If a field is absent or `null`, refuse that act and hand off. Do not fill it from memory. A null price stays null.
4. Cite `field_provenance` when a guest or owner asks why you said something.
5. A mutation writes a new version. Do not edit a live hash in place.

## File shape

```yaml
---
format: business-card/0.2
id: dna_<id>
version: 2
previous_version: 1            # omit on v1
previous_hash: sha256:<hex>    # or "none" for v1
hash: sha256:<hex>             # over the full canonical JSON; never "pending"
acting_hash: sha256:<hex>      # over the 7 acting JSON keys only
organization_id: org_<id>
status: draft                  # draft | owner-confirmed | live
updated: 2026-10-01T00:00:00Z
---
```

Sections in the Markdown document, in order:

1. Identity
2. Voice
3. Sound
4. Offer
5. Operations
6. Policy
7. Handoff
8. Knowledge
9. Provenance
10. Changelog
11. Appendix (optional — not quotable, not in `acting_hash`)

The appendix carries the human subsections (Strategy, Customers, Competitors,
Insights, Visual) and, as machine anchors under their own subheadings, the
operator maps that must not be lost: `### Networks`, `### Infrastructure`,
`### Ports`, and `### Data` for the free-form `appendix` bag. Each anchor is
restored to its top-level card key on parse, so the card hash is unchanged.

## JSON key names (canonical)

The spec prose and the implementation JSON keys differ in a few places. 0.2 canonizes the implementation keys. Use these names in JSON and code:

| Section / concept | JSON key |
|---|---|
| Identity: one-sentence pitch | `identity.elevator_pitch` |
| Voice: samples | `voice.sample_phrases` |
| Sound assets (nested under voice) | `voice.sonic` |
| Offer section | `offerings` |
| Policy section | `policies` |
| Provenance section | `field_provenance` |
| Timestamp (round-trip stable) | `created_at` |
| Version chain | `previous_version` (null on v1, integer after) |
| Format (frontmatter only) | `format: business-card/0.2` — not restored into JSON |
| Provider port bindings (operator, authorized tier) | `ports` — not part of `acting_hash` |
| Sound assets | `voice.sonic` (legacy alias: top-level `sound`) |
| Appendix content | top-level `strategy`, `customers`, `competitors`, `insights`, `visual`; `appendix` is the free-form bag |
| Changelog | `changelog[]`, also returned separately by the parser and taken as the emitter's second argument |

`updated` in the frontmatter maps to `created_at` in the JSON card (the emitter writes `card.updated_at ?? card.created_at`; the parser restores it as `card.created_at`). This is the round-trip stable key.

## Acting fields

### Identity
`name`, `elevator_pitch` (one sentence), `location`/`address`, `phone`, `email`, `timezone`, `source_url`/`website`. `mission`, `founded`, and `values` may also appear.

### Voice
`tone`, `personality`, `sample_phrases` (3–5), `donts`, `lexicon_use`, `lexicon_never`. Sound assets live in `voice.sonic`.

### Sound
A company has a boot sound, the way a machine does. Three assets, each with a state machine: `staged` → `ready` → `retired`. Sound content is stored in `voice.sonic` and is part of `acting_hash` via the `voice` key.

- `sonic_logo` — the mark you hear once, under 4 seconds. Netflix dum-dum, console power-on.
- `voice_logo` — one spoken line: the name plus one welcome sentence. Under 6 seconds.
- `ui_sounds` — notification, success, error. Each under 1.2 seconds. Error is round and quiet, never a buzz.

Canonical JSON in `voice.sonic`, with the Markdown labels in the last column:

| JSON key | Markdown label | Meaning |
|---|---|---|
| `sonic_logo` | `logo` | boot mark |
| `voice_logo.script` | `line` | the spoken line |
| `voice_logo.voice_profile` | `voice` | voice id used to render it |
| `asset_ref` | `asset` | content hash (`sha256:<hex>`), or `null` while staged |
| `description` | `brief` | what the asset should sound like |
| `duration_s` | `seconds` | length in seconds |
| `ui_sounds[]` | `ui` | notification, success, error |

```json
"voice": {
  "sonic": {
    "sonic_logo": { "description": "wooden knock, then a warm muted tone", "duration_s": 4 },
    "voice_logo": { "script": "Welcome to …", "voice_profile": "<voice-id>", "asset_ref": "sha256:<hex>" },
    "ui_sounds": [
      { "description": "single gentle wooden knock" },
      { "description": "two rising soft notes" },
      { "description": "one low rounded tone, no buzz" }
    ]
  }
}
```

Rules:

- **State is derived, not stored.** JSON has no `state` key: an asset is `ready` when `asset_ref` is set and non-null, otherwise `staged`. `retired` is recorded by clearing `asset_ref` and keeping the brief, or by the deployment that owns the bytes.
- A state becomes `ready` only when the asset file exists. A brief is not an asset.
- `asset_ref` is a content hash (`sha256:<hex>`), never a bare filename. Filenames are not content-addressed.
- A voice agent may play `ready` assets only. It must never play `staged` ones.
- A legacy top-level `sound` map (Markdown-shaped: `logo`/`voice_logo`/`ui` with `brief`/`line`/`voice`/`asset`) is accepted on read and normalized into `voice.sonic`. New cards write `voice.sonic` only.
- `draft` status does not block rendering, but machine-rendered audio is not owner confirmation: the owner confirms the *line*, and confirmation is recorded in `field_provenance` before `status` leaves `draft`.

### Offer
A list. Each row: `name`, `kind`, `orderable`, `price` (number or null), `confidence`. Null price is allowed. A made-up price is not — the agent refuses and hands off.

### Operations
All of it is acting-layer: changing any of it moves `acting_hash`.

| JSON key | Markdown label | Meaning |
|---|---|---|
| `hours` | `Hours` | opening hours |
| `channels` | `Channels` | how customers reach the business |
| `delivery_fence` | `Delivery` | delivery area limit |
| `catering` | `Catering` | catering availability, e.g. `"yes, 48h notice"` |
| `catering_lead_time` | `Catering lead time` | notice needed for catering, e.g. `"48h"` |
| `human_confirm` | `Human confirm` | acts requiring a human (short form) |
| `requires_human_confirm` | `Requires human confirm` | the same list under the tier annex's spelling |
| `systems` | `Systems` | operator systems: POS, booking |
| `response_sla` | `Response SLA` | promised reply time, e.g. `"within 24 hours"` |
| `pipeline_stages` | `Pipeline stages` | ordered lead stages, e.g. `["new","contacted","booked"]` |
| `notes` | `Notes` | free-form operator note |

`human_confirm` and `requires_human_confirm` are two spellings of one concept: the tier annex uses the long form, older cards and the emitter's short label use the other. Both are read and both survive a round-trip; a card keeps whichever it used. The same applies to `catering` and `catering_lead_time`, which are distinct fields, not aliases.

### Policy
refunds, cancellations, allergens, alcohol, promises the agent must not make. Empty means hand off, not guess.

### Handoff
`when`, `open_hours`, `channel`, `after_hours`, `to_human[]`, `contact`.

### Knowledge
Pointers to menus, PDFs, FAQs. Not the documents themselves.

### Provenance
`field_provenance` — object keyed by field path (e.g. `"identity.name"`). Each value: `sources[]`, `confidence`, `extractor_agent`, `extracted_at`. Every acting-layer claim an agent might quote traces here. `field_provenance` is **not** part of `acting_hash` — it is metadata about claims, not quotable claims themselves.

### Ports
`ports` records which provider adapters serve each capability port: `model`, `speech`, `telephony`, `realtime_media`, `mesh`, `avatar_dna`, `avatar_render`, `memory`, `identity`, `web`, plus `x-<vendor>` extensions. Each binding names an adapter `id`, its `version`, an optional `manifest_hash`, a `capability_subset`, a `credential_ref` and a fallback policy.

- **References only.** No endpoints, model names or prices. Provider-specific configuration lives in that adapter's `provider-manifest/0.2` under `extensions.x-<vendor>`.
- **No secrets.** A `credential_ref` is a vault pointer (`cred://…`), never a value. A card carrying a literal key is invalid.
- **Authorized tier, not acting.** A new fallback adapter changes operator knowledge, not what an agent may quote, so it changes `hash` but not `acting_hash`.
- **In CARD.md** the bindings travel in the Appendix as one `<!-- machine:ports {...} -->` anchor: machine data under a not-quotable heading, restored to the top-level `ports` key on parse.
- **Full rules:** `spec/provider-ports-0.2.md`. Schemas: `schema/provider-manifest.schema.json`, `schema/credential-ref.schema.json`, `schema/provider-error.schema.json`.

## Canonicalization (hash identity)

The hash chain is only as real as its canonicalization. Every implementation must produce byte-identical canonical JSON:

1. Strip the `hash` field and any `_`-prefixed ephemeral fields.
2. Normalize integral floats to integers (`4.0` → `4`). Python's `json.dumps` writes `4.0`; `JSON.stringify` writes `4`.
3. Prune bottom-up: an empty array or empty object as an object value is identical to a missing key (`"threats": []` ≡ no `threats`). This keeps the Markdown↔JSON round-trip lossless where Markdown omits empty sections.
4. Sort object keys; serialize with `(",", ":")` separators, no whitespace.

**`hash`** = SHA-256 of the canonical full card (all fields except `hash` and `_`-prefixed), stored `sha256:`-prefixed in frontmatter, bare hex in JSON.

**`acting_hash`** = SHA-256 of the canonical JSON of exactly these seven JSON keys:
`identity`, `voice`, `offerings`, `operations`, `policies`, `handoff`, `knowledge`.

`voice.sonic` (sound assets) is included via the `voice` key. `field_provenance` is excluded — provenance records change state without changing what the agent may quote.

Agents pin the quotable surface to `acting_hash`. When `acting_hash` changes, agents must reload before quoting the card again.

**Hash prefix convention:** bare hex in JSON (`^[0-9a-f]{64}$`); `sha256:` prefix in Markdown frontmatter only. Verifiers recompute against the bare-hex JSON form.

**Emit the canonical form.** A writer puts one value per concept in the Markdown, so a reader restores only the canonical key (`location`, not `address`; `voice.sonic`, not a top-level `sound`). Hashes must therefore be computed over that canonical form: an emitter that hashes the caller's legacy spelling produces a document that cannot verify itself. Renaming a field is a reader-tolerant, writer-canonical move.

**Changelog entries.** A structured entry (`at`, `version`, `by`, `change`) is a card field and is hashed. A plain-string entry is render-only: it is written to the section, returned by the parser, and stays out of the JSON, so a 0.1 document keeps the hash it was signed with.

**Publishing guard.** Emitting is not approval. A writer may refuse to render a card whose content matches a secret shape; the core exposes that as an opt-in check on the emitter and as `card-verify --secrets` on the command line, and it never runs by default, because a hasher or renderer that silently drops unusual input cannot be trusted to prove it.

## Mutation

The card mutates. The company is not a snapshot.

Triggers: owner edit, new menu, hour change, review import, tool result that contradicts a field, expired confidence.

Rules:

- A mutation bumps `version`, sets `previous_hash`, recomputes `hash` (and `acting_hash` when the Acting layer changed).
- `previous_version` is `null` on v1 and the integer previous version number after that. Keep it `null` (not absent) on v1 — absence shifts the full hash.
- Inferred fields never overwrite `owner-confirmed` fields.
- A contradiction opens a question for the owner. It does not silently win.
- Changelog gets one line: version, time, what changed, who (owner or extractor).

## Versioning and compatibility

Two different numbers, never interchangeable:

| Number | Where | Means |
|---|---|---|
| `format: business-card/<major>.<minor>` | frontmatter only (R5) | the standard this document claims |
| `version` | frontmatter and JSON | this company's revision; a positive integer that bumps on every mutation |

Rules:

- **MAJOR** is breaking: a removed or renamed key, a changed hash rule, or a change to the acting-layer key set. A reader that does not implement the major MUST fail closed and name the format. No best-effort parsing.
- **MINOR** is additive only: a new optional key, a new enum value with a documented default, a new annex. A card valid under `major.minor` stays valid under `major.(minor+n)` with no edit, and the canonical bytes of an unchanged card do not change.
- **Errata** are prose-only clarifications. No schema change, no hash change.
- **A new optional field declares its tier and stays out of `acting_hash`** unless a major bump says otherwise. `ports` (provider surface) and `infrastructure` are the worked examples: authorized-tier metadata, hashed in `hash`, absent from `acting_hash`.
- **Deprecation** lasts at least one minor. The schema may annotate a key as deprecated; the card never carries the annotation.
- **Readers**: MUST read every earlier minor of a major they implement; MUST refuse a higher major; SHOULD warn-read a higher minor only when every field they need is known and they hash the whole JSON generically.
- **Writers** emit the format they implement. Silent downgrade or upgrade is non-conformant.
- **0.1 is legacy**: still readable, never written.

Migration from the 0.1 draft to this versioned form: `spec/migration-0.2-draft-to-versioned.md`.

## What any agent may produce from a card

| Agent | Reads | May do | May not |
|---|---|---|---|
| Front desk | voice, offerings, operations, policies, handoff | answer, book within rules | price if null, refund, allergen promise |
| Sales | voice, offerings, appendix customers | draft outreach | send, invent proof |
| Content | voice, lexicon, offerings | draft pages and posts | publish, use appendix as copy |
| Sound | voice.sonic briefs, voice.sample_phrases | write a jingle brief, call the sonic skill | play staged assets |
| Policy | policies, handoff | allow / deny / ask | widen a gate |

## Skill: sonic-brand

Name: `sonic-brand`
Input: a `business-card/0.2` file.
Output: patches `voice.sonic` only. Never touches offerings, policies, or other voice fields.

1. Load identity and voice. **Refusal:** if `identity.name` or `voice.tone` is missing, stop and ask. Do not score a jingle for a company you cannot name.
2. `sonic_logo` brief, under 4 seconds, matched to temperament.
3. `voice_logo` line: the name plus one welcome sentence from `identity.elevator_pitch`. No hype words from `voice.donts`/`voice.lexicon_never`.
4. `ui_sounds` briefs: notification, success, error. Error is round and quiet.
5. Speak the voice logo. Record the content hash on `voice.sonic.voice_logo.asset_ref`. State becomes `ready` only after the file exists.
6. Leave `sonic_logo` and `ui_sounds` `staged` until an audio renderer produces them.
7. Write the patch into `voice.sonic`. Bump version, chain the hash, append a changelog line.

## Conformance

A file claiming `format: business-card/0.2` must:

- carry a real `hash` and `acting_hash` (no placeholders);
- keep the section order above;
- record sound assets as content hashes with honest states;
- round-trip Markdown↔JSON without loss under the canonicalization rules;
- validate against the JSON Schema at `schema/business-card.schema.json`;
- if it binds provider ports, pass `conformance/providers/cases.json` in both implementations (`npm test`, `conformance/check_provider_parity.py`);
- never place Appendix content (personas, inferred competitors, SWOT) where an agent could quote it as fact.
