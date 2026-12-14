# Provider ports — `business-card/0.2` annex

**Status:** draft standard · 2026-12-14 · normative annex to `spec/business-card-spec.md`
**Schemas:** `schema/provider-manifest.schema.json`, `schema/credential-ref.schema.json`, `schema/provider-error.schema.json`
**Implementation:** `implementations/typescript/src/provider-ports.ts`, `implementations/python/provider_ports.py`
**Conformance:** `conformance/providers/cases.json`, `conformance/check_provider_parity.py`

## 1. The rule

A card says **what** the business needs done, never **who** does it.

- The card carries a port binding: a port name, the capabilities required, and
  an ordered list of adapter references.
- Each adapter declares what it can do in a **provider manifest**: id, version,
  port, capabilities, auth interface kind, credential-reference format.
- Provider-specific configuration (endpoints, model names, prices, regions,
  vendor toggles) lives only in the manifest's namespaced `extensions` bag.
  It never appears in a card.
- Secrets never appear in either document. A card holds a **credential
  reference**; the vault holds the value.

The test for this rule is mechanical: `validateProviderManifest()` rejects an
unknown core key, and `validatePorts()` rejects a provider-specific field or a
secret in the card. Both run in `npm test` and in `check_provider_parity.py`.

## 2. The ports

Ten ports are defined. A card may bind any subset. A port name outside this
list MUST use the `x-<vendor>` extension form.

| Port | What flows through it | Checklist categories it covers |
|---|---|---|
| `model` | text generation, reasoning, embeddings, rerank, image understanding, OCR | LLM, embeddings/rerank, vision, OCR |
| `speech` | speech to text, text to speech, voice listing | STT, TTS |
| `telephony` | inbound/outbound calls, numbers, call control | telephony |
| `realtime_media` | live audio/video sessions, ICE, offers/answers | realtime media |
| `mesh` | store-and-forward relay messaging (e.g. Meshenger) | mesh |
| `avatar_dna` | character parameters, appearance encoding | avatar DNA |
| `avatar_render` | image, video and animated rendering of a character, including media upscale and lip-sync | avatar render, video, image, upscale, lip-sync |
| `memory` | storage, retrieval, knowledge chunks | memory/storage |
| `identity` | card resolution, verification, acting-hash lookup | identity, search/browsing |
| `web` | web page fetching and extraction (scrape/fetch) | scrape/fetch |

`payments` and `search` keep their 0.2 treatment: a payment provider is bound
through the business's own systems (see `operations.systems`), and search is a
capability of a `model` or `memory` adapter. `web` fetches a URL the caller
names; it adds no search ranking and no payment flow. If a real need appears
for another port, a dedicated port is added by annex revision (see §11), never
invented inline.

## 3. Port bindings in the card

```yaml
ports:
  model:
    required: true
    capabilities: [model.generate, model.embed]
    providers:
      - id: model_openrouter
        version: 3.2.0
        manifest_hash: <sha256 hex>
        credential_ref: "cred://org_demo0001/model_openrouter/primary?rot=2026-12-31"
        priority: 1
        fallback: true
      - id: model_local
        version: 0.9.4
        credential_ref: "cred://org_demo0001/model_local/primary"
        priority: 2
  speech:
    providers:
      - id: tts_acme
        version: 1.4.0
        capability_subset: [speech.synthesize]
        credential_ref: "cred://org_demo0001/tts_acme/primary"
```

Rules:

1. **Tier: authorized.** Like `infrastructure`, a port binding is operator
   knowledge. It is in `authorized_view` and `owner_view`, never in
   `public_view`.
2. **Not in `acting_hash`.** Swapping a fallback adapter, or adding a second
   provider, does not change what the agent may quote, so it must not force a
   quotable-surface reload. Adding or removing `ports` changes `hash` only.
3. **References only.** `id`, `version`, optional `manifest_hash`,
   `capability_subset`, `credential_ref`, `priority` (1–99), `fallback`,
   `enabled`. Any other key is invalid.
4. **At least one provider** per bound port. An empty list is an error, not an
   "unset" state: omit the port instead.
5. **`priority` is a preference, not a promise.** Lower runs first. A retryable
   error (see §8) on a provider with `fallback: true` lets the caller try the
   next one in order. Non-retryable errors do not silently fall through.
6. **`manifest_hash` pins the contract, not the vendor build.** The hash
   covers the manifest's behavioural fields (`format`, `id`, `version`, `port`,
   `capabilities`, `auth`, `credential_ref_format`, `limits`, `unsupported`);
   it ignores `display_name` and the `extensions` bag. A provider that rebuilds
   its adapter (new engine string, new region) keeps the pin valid; a changed
   capability contract does not, and the binding is refused until the operator
   re-pins it.
7. **`capability_subset` narrows, never widens.** It selects which of the
   manifest's capabilities this binding may use.
8. **In Markdown, bindings ride in the Appendix** as one
   `<!-- machine:ports {...} -->` anchor under `### Ports`. The appendix is not
   quotable, which matches the authorized tier; the parser restores the anchor
   to the top-level `ports` key, so the card hash is unchanged.

### 3.1 Selection and replacement

`selectProvider(port, requiredCapabilities, entries, manifests)` is the
replacement gate. Given a card's binding and the installed manifests it returns
the first adapter that provably covers the requirement, or an explicit refusal.

Algorithm, in order:

1. Reject an unknown port, a malformed capability name, or a capability whose
   first segment is not the port: `PORT_INVALID_INPUT`.
2. Sort entries by `priority` (default 1, stable), drop `enabled: false`.
3. For each entry: resolve its manifest by `id`; if the entry has a
   `manifest_hash`, it must equal the contract hash (§3 rule 6).
4. The manifest must declare every required capability, and, when the entry has
   `capability_subset`, that subset must include every required capability.
5. The first entry that passes wins. Later entries stay as fallbacks for
   retryable call-time errors.

Refusals:

| Situation | Code |
|---|---|
| no enabled entry | `PORT_PROVIDER_ERROR` |
| every enabled entry lacks a required capability | `PORT_UNSUPPORTED_CAPABILITY` |
| some entries are unusable (missing manifest, pin mismatch) | `PORT_PROVIDER_ERROR` |
| bad port or bad required capability | `PORT_INVALID_INPUT` |

Two consequences matter for replacement:

- **Selection never writes to the card.** A swap that keeps the same manifest
  contract leaves the card bytes, `hash`, `acting_hash` and the ports appendix
  identical. That is the "replace the provider, keep the identity" proof.
- **A missing capability is a refusal, not a degraded call.** The caller gets
  `PORT_UNSUPPORTED_CAPABILITY` and the card is untouched; no partial binding,
  no silent substitute.

## 4. Provider manifest

`provider-manifest/0.2` is the only document an adapter declares. It is
content-addressed by the card's optional `manifest_hash`.

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | `provider-manifest/0.2` |
| `id` | yes | stable lowercase adapter id, 3–63 chars `[a-z0-9._-]` |
| `version` | yes | adapter release, semantic version |
| `port` | yes | one of the ten ports, or `x-<vendor>` |
| `capabilities` | yes | at least one capability declaration (§5) |
| `auth` | yes | `{ kind, test_capability? }` (§6) |
| `credential_ref_format` | required unless `auth.kind` is `none` | §7 shape declaration |
| `display_name` | no | human label, ≤ 80 chars |
| `limits` | no | `timeout_ms`, `rate_limit_rpm`, `max_concurrency`, `max_input_bytes`, `max_output_bytes` |
| `unsupported` | no | capabilities this adapter explicitly does not implement |
| `extensions` | no | vendor bag, keys MUST start `x-` |

Example: `conformance/providers/manifest.example.json`.

Rules:

1. **Declared, not discovered.** An adapter that does not declare a capability
   does not have it. `unsupported` exists so a known gap is stated once, not
   discovered in production.
2. **No contradictions.** A capability cannot appear in `capabilities` and in
   `unsupported`.
3. **`test_capability`** names the cheapest declared capability that proves the
   credential works. It is the health check hook.
4. **`extensions` is the pressure valve.** Endpoints, model ids, regions and
   vendor toggles go there, namespaced `x-<vendor>`. Core code MUST NOT read
   them.

## 5. Capability declarations

A capability name is **port-scoped**: `<port>.<verb>` or `<port>.<verb>.<noun>`.
The first segment MUST equal the manifest's `port` (extension ports skip this
check because their names contain a hyphen).

```json
{
  "name": "speech.synthesize",
  "version": "1",
  "streaming": true,
  "deterministic": false,
  "limits": { "timeout_ms": 30000 },
  "params_schema": "sha256:<hex>"
}
```

- `version` is the capability contract version, independent of the adapter
  release. Additive change bumps it; a removed parameter needs a new name.
- `deterministic: true` licenses caller caching.
- `streaming: true` means partial results arrive before completion.
- `params_schema` points at a JSON Schema by URI or content hash. The manifest
  does not inline it.

### 5.1 Canonical capability names

The name grammar is open: an adapter may declare any port-scoped name that
matches §5. For portability, amendment 1 (2026-12-14) names five capabilities
that had no canonical name in the first 0.2 text. The identifier uses the
standard term for the operation where one exists (`vision`, `ocr`, `lip_sync`),
even when that term is a noun.

| Capability | Port | Means | Boundaries |
|---|---|---|---|
| `web.fetch` | `web` | Fetch a URL the caller names and return the page content, optionally extracted to readable text or structured data (scrape/fetch) | No search ranking, no crawling beyond the requested URL; URL allow-lists and egress policy are operator policy, not card fields |
| `model.vision` | `model` | Image understanding: images in, text or structured JSON out (caption, classify, answer questions about an image) | Understanding, not rendering or generating character media (`avatar_render`) |
| `model.ocr` | `model` | Optical character recognition: text and layout extracted from images or document pages | Separate from `model.vision` so a card can require text extraction without general image understanding, or the reverse |
| `avatar_render.upscale` | `avatar_render` | Image or video super-resolution: a larger or sharper output from a smaller input | A media transform, not generation; the adapter declares its factor in `params_schema` |
| `avatar_render.lip_sync` | `avatar_render` | Animate a portrait or character image to match an audio track | Rendered output; an adapter that delivers it live during a session declares `streaming: true` on the capability |

Why these ports:

- **`web` is a new port.** Fetching an arbitrary URL is egress to the open web
  with its own adapter class (crawler, headless browser or reader service),
  its own rate limits and its own auth. Filing it under `memory` (a store),
  `model` (inference) or `identity` (card verification) would let a card claim
  one flow while requiring another.
- **`model.vision` and `model.ocr` are capabilities of `model`.** They are
  inference over non-text input, have the same manifest shape as text models,
  and a multimodal adapter can declare them beside `model.generate` under one
  credential. No new port is needed.
- **`avatar_render.upscale` and `avatar_render.lip_sync` are capabilities of
  `avatar_render`.** They produce or enhance character image and video output,
  which is already that port's flow. No new port is needed.

These names stay port-scoped: `web.fetch` is valid only on a `web` adapter, a
`model` adapter cannot claim `avatar_render.upscale`, and a required capability
an adapter does not declare is refused with `PORT_UNSUPPORTED_CAPABILITY` by
`selectProvider` (§3.1), never silently degraded. No vendor, engine, endpoint
or price appears in any of the names.

## 6. Auth interface kinds

One of nine values. The kind describes the handshake, not the vendor.

| Kind | Use when |
|---|---|
| `none` | Anonymous or network-level trust only |
| `api_key` | Static key in a header or query |
| `bearer_token` | Short-lived opaque token |
| `oauth2_client_credentials` | Machine-to-machine OAuth2 |
| `oauth2_authorization_code` | Delegated user consent |
| `signed_request` | Request signature (HMAC, AWS SigV4 style) |
| `mtls` | Client certificate |
| `device_pairing` | Pairing code or device grant |
| `session_cookie` | Browser-session reuse, last resort |

`auth.kind` MUST NOT be inferred from a URL, a header name or a vendor name.

## 7. Credential references

A credential reference is a pointer to a vault slot. It carries scope, provider
and rotation metadata, and never a value.

```
cred://<scope>/<provider-id>/<slot>[?kid=<n>][&rot=<YYYY-MM-DD>]
```

| Part | Rule |
|---|---|
| scheme | literal `cred` |
| scope | `org_<id>`, `agent_<id>` or `user_<id>`; id is 3–64 `[A-Za-z0-9_-]` |
| provider-id | same grammar as the manifest `id` |
| slot | lowercase, 2–32 chars `[a-z0-9_-]`; `primary` is conventional, `rotate` and `webhook` are reserved |
| `kid` | optional integer key id, for rotation without renaming |
| `rot` | optional ISO date the vault should rotate by |

Valid: `cred://org_demo0001/model_openrouter/primary?rot=2026-12-31`
Invalid: `sk-proj-…` (a value), `cred://org_demo0001/tts_acme/primary?token=abc`
(an unknown parameter), `cred://ORG_x/…` (uppercase scope).

Rules:

1. **Grammar first.** The token grammar excludes the character classes real
   keys use (uppercase, spaces, `:` beyond the scheme, arbitrary query keys).
2. **Prefix second.** `validateCredentialRef()` additionally rejects known
   secret shapes: PEM private keys, `sk-`, `sk_live_`/`sk_test_`, `AKIA…`,
   `ghp_…`, `xox?-`, `AIza…`, JWT (`eyJ…`), `Bearer …`, `Basic …`,
   `AccountKey=…`.
3. **No repair.** A reference that fails either check is rejected. Never
   trim, re-case or "fix" it: a repaired secret is still a leaked secret.
4. **Rotation is vault work.** The card may carry a `rot` hint; rotating the
   value happens in the vault and the reference stays stable.
5. **Whole-document scan.** `findSecretMaterial()` walks a card or manifest and
   reports secret-bearing keys (`api_key`, `token`, `password`, …) and
   secret-shaped values. Public keys are fine: `public_key` is not a secret
   key, and a hex ed25519 key is not a secret shape.

### 7.1 Rotation semantics

`kid` and `rot` are metadata, never values. The vault holds the keys; the card
holds a pointer.

- **`kid` pins a key id inside the slot.** It is a non-negative integer
  (`0`–`999999999` by grammar). Key ids are unique within a slot. A reference
  without `kid` means "whatever kid is active now": it is
  **rotation-transparent**, so a vault rotation changes no card byte.
- **`rot` is an owner hint, not a selector and not proof.** It is the ISO date
  by which the owner wants the vault to rotate. Resolution never picks a kid
  from it, and a `rot` date in the past does not refuse a working credential:
  an overdue rotation is a task for the vault, not a reason to break calls.
- **The vault slot has one active kid, at most one kid in grace, and any number
  of retired kids.** `grace_until` is an ISO date and the grace window is open
  through the end of that date (inclusive), so the answer does not depend on a
  clock timezone. From the next UTC day the old kid is retired.
- **Resolution is pre-flight and named.** `resolveCredentialRotation(ref,
  slot, now)` answers with the selected kid or one of five refusals. Each
  refusal also carries a normalized provider code, so callers still branch on
  the six-code taxonomy (§8). The taxonomy is not widened.

| Refusal | When | `port_code` |
|---|---|---|
| `ROTATION_MALFORMED` | bad `kid`/`rot` marker, a literal key in either, bad `now`, or bad slot state | `PORT_INVALID_INPUT` |
| `ROTATION_UNKNOWN_KID` | the pinned kid is not in the slot | `PORT_AUTH_FAILED` |
| `ROTATION_RETIRED_KID` | the pinned kid is retired, or its grace window has ended | `PORT_AUTH_FAILED` |
| `ROTATION_OVERLAP` | two active kids, two kids in grace, or a duplicate kid | `PORT_AUTH_FAILED` |
| `ROTATION_NO_ACTIVE_KEY` | the slot has no active kid | `PORT_AUTH_FAILED` |

A refusal never re-points to the new active kid. Quietly resolving a retired
kid to its successor would hide a completed rotation from the operator.

- **`credential_ref_format.rotation`** declares the binding rule:
  `optional` (default) accepts kid-less references; `required` means the
  binding MUST pin a kid (for vendors whose credential is a keyed pair, where
  key id is part of the auth). `validateRotationBinding()` checks one card
  binding against that declaration.
- **Card edits vs vault work.** Editing `kid` in a card changes `ports`, so it
  changes `hash` (owner-confirmed, re-emitted) but never `acting_hash`: `ports`
  is authorized-tier and not quotable. Rotating the value inside the vault
  changes neither.

### 7.2 Adapter obligations

1. **Never resolve a reference.** The vault resolves; the adapter receives a
   resolved handle or value for one call. An adapter that parses `cred://`
   itself has taken over the vault's job.
2. **Never echo, log or put a reference in an error.** `PORT_*` messages carry
   no secrets, endpoints or raw upstream bodies (§8). A reference is safer than
   a value, but it still names a vault slot, so it stays out of logs too.
3. **Reference-only stays reference-only.** Manifests and cards declare
   `cred://` shapes. Neither `kid` nor `rot` may hold a literal key; the
   validator refuses such a reference and the whole-document scan reports it.
4. **No rotation side effects.** An adapter must not rotate, retire or create
   vault keys. Rotation is owner or vault automation work, never a call-time
   repair.

### 7.3 Migration from the unversioned draft

The grammar did not change in this revision, so existing references stay valid
and no card needs re-emitting:

- **`?kid=` references keep pinning.** They now have a named retirement
  behaviour: unknown or retired kids are refused by code, not re-pointed.
- **Kid-less references are now formally rotation-transparent.** They already
  resolved to the current slot; the rule is now written down.
- **`?rot=` references keep working as hints.** Nothing is enforced on the
  date; overdue rotation is reported by the vault, not by the card.
- **If a manifest sets `rotation: "required"`**, every card binding for it must
  now pin a `kid`. That field previously only had to be `optional` or
  `required`; if it was set to `required` while bindings stayed kid-less, add
  the kid or set it back to `optional` in the same owner-confirmed edit.
  Setting `rotation` to `required` in a manifest does not change any card hash.

No CARD.md grammar, canonicalization rule, tier view or hash input changed.


## 8. Error taxonomy

Six codes. A caller branches on `code` and `retryable`, never on a vendor's
error string.

| Code | Meaning | Typical transport | Retryable |
|---|---|---|---|
| `PORT_AUTH_FAILED` | credential rejected or missing | 401, 403 | no |
| `PORT_RATE_LIMITED` | quota or throttle | 429 | yes, honor `retry_after_ms` |
| `PORT_TIMEOUT` | no answer in time | 408, 504 | yes |
| `PORT_UNSUPPORTED_CAPABILITY` | adapter cannot do this | 404, 405, 501 | no |
| `PORT_INVALID_INPUT` | caller's request is wrong | 400, 409, 422 | no |
| `PORT_PROVIDER_ERROR` | upstream failure, or unmapped | 5xx, network, unknown | yes |

Normalized envelope (`provider-error/0.2`):

```json
{
  "code": "PORT_RATE_LIMITED",
  "port": "speech",
  "provider_id": "tts_acme",
  "capability": "speech.synthesize",
  "retryable": true,
  "retry_after_ms": 5000,
  "upstream_status": 429,
  "request_id": "req_…",
  "message": "Rate limit reached; retry in 5s."
}
```

Rules:

1. **A recognized adapter classification wins over the transport status.** An
   adapter that learns a 500 was really a throttle reports
   `PORT_RATE_LIMITED`. An unrecognized `kind` falls through to the status
   table.
2. **`message` is for humans.** It MUST NOT contain secrets, endpoints or raw
   upstream bodies.
3. **Fallback is bounded.** Only retryable codes may move to the next provider
   in `ports.<port>.providers`, at most once per provider per call.

## 9. Conformance

`conformance/providers/cases.json` is the contract. It holds:

- credential references that must be accepted and rejected, with reasons;
- rotation cases: `kid` selection, grace windows, named refusals, and
  `credential_ref_format.rotation` binding rules (`rotation.json`);
- one or more cases per normalized error code, with expected `code` and
  `retryable`;
- valid and invalid provider manifests;
- valid and invalid card `ports` maps;
- the canonical capabilities from §5.1: a `web` adapter with `web.fetch`, a
  `model` adapter with `model.vision` and `model.ocr`, an `avatar_render`
  adapter with `avatar_render.upscale` and `avatar_render.lip_sync`, and a
  capability declared under a port it does not belong to, which is refused.

`conformance/providers/replacement.json` holds the replacement cases: one card,
interchangeable manifests, and nine selection cases (baseline, rebuilt
implementation, different vendor, partial adapter refused, fallback past the
partial adapter, pin mismatch, narrowed subset, disabled adapter, wrong-port
capability). The TypeScript suite additionally asserts the card-level
invariants that a case file cannot express: identical emitted Markdown, card
hash, `acting_hash` and ports appendix after a swap, and an unchanged card after
a refusal.

Both implementations run the same files:

```bash
npm test --prefix implementations/typescript        # TS suite, incl. schema cross-check
python3 conformance/check_provider_parity.py         # TS vs Python, every field
```

A new provider surface change adds cases to that file first. A language that
cannot pass them is not conformant.

## 10. Out of scope for 0.2

Kept out on purpose, to be added by annex revision or by the implementing
system, never by surprise in the core:

- provider health-check execution (the manifest only names `test_capability`);
- fallback *scheduling* beyond ordered retry (budgets, circuit breakers);
- price, quota and billing data;
- endpoint URLs, model identifiers, regions;
- secret values, encrypted or not;
- per-customer provider selection policy (the card records the binding; the
  platform records who may change it).

## 11. Amendments and contract index

The provider surface is versioned by this annex and by the manifest format
string. Both stay at `0.2`: the amendment below is additive, and changing the
format string would change every manifest's contract hash and every card
`manifest_hash` pin, which is exactly the break this annex avoids.

| Contract | Version | Amendment | Date | Compatibility |
|---|---|---|---|---|
| `provider-ports-0.2` / `provider-manifest/0.2` | 0.2 (amendment 1) | Added port `web`; named canonical capabilities `web.fetch`, `model.vision`, `model.ocr`, `avatar_render.upscale`, `avatar_render.lip_sync`; §5.1 boundaries and §9 cases | 2026-12-14 | Additive: a card or manifest valid before this amendment is valid after it, with identical canonical bytes. Readers that do not know `web` fail closed on a manifest that uses it, as the unknown-enum rule requires. No CARD grammar, canonicalization rule, tier view, vector or hash input moved. |

Consumers: any CARD builder that validates `provider-manifest/0.2` (the
HelixMain/OMO provider registry is the first). A consumer that implements the
port enum as a closed list must take this amendment before it can accept a
`web` adapter; it does not need a card or manifest rewrite to accept documents
that do not use the new names.
