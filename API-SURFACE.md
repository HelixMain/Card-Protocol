# API and authorization surface

Every entry point this repo exports, what it checks before it acts, and what it
deliberately leaves to the caller. One row per public entry, for both
implementations. Line numbers are checked by `src/tests/docs.test.ts`, so a
stale row fails the build.

The rule behind the map: **rendering and hashing are total, checking is
separate.** A hasher that refused unusual input could not hash the card it is
asked to prove, so validation lives in named checks the caller runs, not hidden
in the hasher.

## Entry points

| Entry | Location | Validates before acting | Leaves to the caller |
|---|---|---|---|
| `canonicalJson` | `implementations/typescript/src/business-md.ts:11` | Shape only: rejects non-finite numbers, prunes empty objects/arrays bottom-up | Card schema, tiers, secrets |
| `cardHash` | `implementations/typescript/src/business-md.ts:73` | None beyond canonicalization; strips `hash` and `_`-prefixed keys from its own input | Card schema; hash is a fingerprint, not an approval |
| `actingHash` | `implementations/typescript/src/card-md.ts:32` | Keys fixed to the seven acting keys; never reads `field_provenance` or `ports` | Whether those claims are true |
| `emitCardMd` | `implementations/typescript/src/card-md.ts:229` | Canonicalizes legacy spellings before hashing; with `{checkSecrets:true}` refuses secret-shaped content | Schema validation; the secret check unless asked for |
| `parseCardMd` | `implementations/typescript/src/card-md-parse.ts:219` | Rejects any `format` other than `business-card/0.1` or `0.2`; tolerates legacy labels | Hash and `acting_hash` (see `verifyCardMd`) |
| `verifyCardMd` | `implementations/typescript/src/card-md-parse.ts:525` | Recomputes `acting_hash` first, then `hash`, and returns `{ok, reason}`; never throws on a bad document | Tier hashes, schema, secrets |
| `tierViews` | `implementations/typescript/src/tiers.ts:100` | Requires `card.id`, otherwise throws | That the input card was hash-verified |
| `verifyTierHash` | `implementations/typescript/src/tiers.ts:153` | Canonical-hashes the view it is given and compares | That the view is decrypted from the right tier |
| `validateCredentialRef` | `implementations/typescript/src/provider-ports.ts:203` | Scheme, lowercase scope, tenant length, slot grammar, allowed query keys, no secret shapes, no repairs | Whether the referenced secret still exists |
| `findSecretMaterial` | `implementations/typescript/src/provider-ports.ts:228` | Walks a whole document and reports every secret-shaped value with its path | Nothing; it is a report, not a blocker |
| `validateProviderManifest` | `implementations/typescript/src/provider-ports.ts:299` | Port name, capability names, auth kinds, credential refs, limits, unsupported declarations | Provider vendor behaviour |
| `validatePorts` | `implementations/typescript/src/provider-ports.ts:433` | Port names, binding shape, priority, pin format, capability refs | Whether an adapter is reachable now |
| `selectProvider` | `implementations/typescript/src/provider-ports.ts:595` | Port and capability names, manifest resolution, contract pin, capability cover; refuses with a normalized code instead of degrading | Actually calling the provider |
| `normalizeProviderError` | `implementations/typescript/src/provider-ports.ts:166` | Maps status and payload onto six codes, including `retryable` | Retry policy |
| `parseCredentialRef` | `implementations/typescript/src/provider-ports.ts:777` | Splits a grammar-valid reference into scope, provider, slot, `kid`, `rot`; returns `null` instead of repairing it | Whether the vault slot holds that kid |
| `resolveCredentialRotation` | `implementations/typescript/src/provider-ports.ts:803` | Reference shape, ISO `now`, slot state (one active kid, at most one in grace, no duplicates). Names five refusals, each mapped onto the six codes, and never re-points a retired kid | Whether the vault honours a rotation or a `rot` hint |
| `validateRotationBinding` | `implementations/typescript/src/provider-ports.ts:880` | Credential-ref validity first (including the literal-key refusal), then the manifest's `credential_ref_format.rotation` rule | Vault slot state |
| `canonical_json` | `implementations/python/canonical.py:52` | Same rules as `canonicalJson` | Same |
| `canonical_hash` | `implementations/python/canonical.py:59` | Same as `cardHash` | Same |
| `acting_hash` | `implementations/python/canonical.py:81` | Same as `actingHash` | Same |
| `tier_views` | `implementations/python/tiers.py:79` | Requires `id` | Same |
| `verify_tier_hash` | `implementations/python/tiers.py:122` | Same as `verifyTierHash` | Same |
| `validate_credential_ref` | `implementations/python/provider_ports.py:199` | Same as `validateCredentialRef` | Same |
| `find_secret_material` | `implementations/python/provider_ports.py:220` | Same as `findSecretMaterial` | Same |
| `validate_provider_manifest` | `implementations/python/provider_ports.py:288` | Same as `validateProviderManifest` | Same |
| `validate_ports` | `implementations/python/provider_ports.py:419` | Same as `validatePorts` | Same |
| `select_provider` | `implementations/python/provider_ports.py:566` | Same as `selectProvider` | Same |
| `parse_credential_ref` | `implementations/python/provider_ports.py:720` | Same as `parseCredentialRef` | Same |
| `resolve_credential_rotation` | `implementations/python/provider_ports.py:738` | Same as `resolveCredentialRotation` | Same |
| `validate_rotation_binding` | `implementations/python/provider_ports.py:835` | Same as `validateRotationBinding` | Same |

## Executable entry points

`card-verify` is the one command. It is a wrapper: all parsing, hashing and
secret detection belongs to `verifyCardMd` and `findSecretMaterial`, and the CLI
only chooses an exit code and a line of text.

```bash
card-verify CARD.md              # verify a file
card-verify - < CARD.md          # verify stdin
card-verify CARD.md --secrets    # also refuse secret-shaped content
card-verify CARD.md --json       # machine-readable result, same codes
```

| Exit | Meaning | What produced it |
|---|---|---|
| 0 | verified | `verifyCardMd` reproduced `acting_hash` and `hash` |
| 1 | integrity failure | a hash does not match the content |
| 2 | unreadable document | parse or frontmatter-format error |
| 3 | usage error | no input, two inputs, unknown flag, unreadable file |
| 4 | secret-shaped content | `--secrets` found a value `findSecretMaterial` rejects |

The conformance scripts are read-only and have their own exit codes:

| Script | Reads | Writes | Exit code |
|---|---|---|---|
| `conformance/check_tier_parity.py` | fixtures, both implementations | nothing | non-zero on any parity or tier-hash mismatch |
| `conformance/check_provider_parity.py` | provider cases, both implementations | nothing | non-zero on any case or message mismatch |
| `conformance/scan_secrets.py` | every non-ignored file, tracked or not | nothing | non-zero on an unexpected or stale allow-list entry |
| `conformance/vectors/generate_canonical.py --check` | vectors | nothing with `--check` | non-zero if a vector does not reproduce |

## Gaps

1. **The publishing guard is opt-in.** `emitCardMd(card, changelog,
   {checkSecrets:true})` and `card-verify --secrets` both refuse secret-shaped
   content, but the default stays total by design: the emitter must be able to
   round-trip a card that a verifier, not the writer, is supposed to judge. A
   caller who publishes without the flag gets no check.
2. **`verifyCardMd` checks integrity, not authorization.** A document whose
   hashes hold says nothing about who may read which tier; tier decisions are
   the caller's, with `verifyTierHash` as the primitive.
3. **`tierViews` trusts its input.** Calling it on an unverified card yields
   views of unverified data. This is why `verifyCardMd` runs first in every
   test and script here.

None of these are open holes today: the conformance scripts always verify
before they read, and the secret scan gates every commit. They are recorded so
the next reader does not assume a guarantee this repo does not make.
