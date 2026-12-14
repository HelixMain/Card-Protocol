/**
 * Credential rotation contract (provider-ports-0.2 §7.1).
 * Run: npm test
 *
 * The shared cases live in conformance/providers/rotation.json and are also
 * run by the Python mirror. This file adds the card-level invariants a case
 * file cannot express: a vault rotation with a kid-less reference changes no
 * card byte, a card-level kid edit changes `hash` but never `acting_hash`, and
 * a completed rotation refuses the old kid by name instead of re-pointing it.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { cardHash } = require("../business-md");
const { emitCardMd, actingHash } = require("../card-md");
const { verifyCardMd } = require("../card-md-parse");
const {
  resolveCredentialRotation,
  validateRotationBinding,
  validateCredentialRef,
  secretKind,
  findSecretMaterial,
} = require("../provider-ports");

const ROOT = path.resolve(__dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const rotation = JSON.parse(read("conformance/providers/rotation.json"));
const fixture = JSON.parse(read("conformance/fixtures/tiered-card.json"));

const refOf = (c: any): string => (c.ref !== undefined ? c.ref : (c.ref_parts || []).join(""));

/** Shaped string built from parts: no literal key in source, no allow-list entry. */
const secretShaped = () => ["sk", "live", "abcdef123456"].join("_");

function cardWithTtsRef(ref: string) {
  const card = JSON.parse(JSON.stringify(fixture));
  card.ports.speech.providers[0].credential_ref = ref;
  return card;
}

test("every shared rotation case returns its expected answer", () => {
  assert.ok(rotation.cases.length >= 15, "expected the rotation case set");
  for (const c of rotation.cases) {
    const got = resolveCredentialRotation(refOf(c), c.slot, c.now);
    for (const [key, want] of Object.entries(c.expect)) {
      assert.deepEqual(got[key], want, `${c.name}: ${key}`);
    }
    if (c.expect.ok === false) {
      assert.equal(got.retryable, false, `${c.name}: a rotation refusal is never retryable`);
      assert.ok(got.detail && got.detail.length > 0, `${c.name}: refusal must explain itself`);
    }
  }
});

test("every shared rotation binding returns its expected answer", () => {
  assert.ok(rotation.bindings.length >= 5, "expected the binding case set");
  for (const c of rotation.bindings) {
    assert.deepEqual(validateRotationBinding(refOf(c), c.manifest), c.expect, c.name);
  }
});

test("same hash, new kid: a vault rotation changes no card byte", () => {
  const ref = "cred://org_conformance/tts_alpha/primary";
  const card = cardWithTtsRef(ref);
  const md = emitCardMd(card, card.changelog || []);
  const hash = cardHash(card);
  const acting = actingHash(card);

  const before = resolveCredentialRotation(ref, { keys: [{ kid: 1, state: "active" }] }, "2026-12-14");
  const after = resolveCredentialRotation(
    ref,
    {
      keys: [
        { kid: 1, state: "grace", grace_until: "2026-12-31" },
        { kid: 2, state: "active" },
      ],
    },
    "2026-12-14"
  );

  assert.equal(before.ok, true);
  assert.equal(before.kid, 1, "before rotation the active kid resolves");
  assert.equal(after.ok, true);
  assert.equal(after.kid, 2, "after rotation the new active kid resolves");
  assert.equal(after.pinned, false, "a kid-less reference is rotation-transparent");

  // The vault moved; the card did not. Same bytes, same hashes.
  const again = emitCardMd(card, card.changelog || []);
  assert.equal(again, md);
  assert.equal(cardHash(card), hash);
  assert.equal(actingHash(card), acting);
  assert.equal(verifyCardMd(md).ok, true);
});

test("rotation completed: the old kid is refused by name, not re-pointed", () => {
  const ref = "cred://org_conformance/tts_alpha/primary?kid=1";
  const card = cardWithTtsRef(ref);
  const md = emitCardMd(card, card.changelog || []);
  assert.equal(verifyCardMd(md).ok, true, "the signed card is still intact");

  const got = resolveCredentialRotation(
    ref,
    {
      keys: [
        { kid: 1, state: "grace", grace_until: "2026-12-31" },
        { kid: 2, state: "active" },
      ],
    },
    "2027-01-01"
  );
  assert.equal(got.ok, false);
  assert.equal(got.code, "ROTATION_RETIRED_KID");
  assert.equal(got.port_code, "PORT_AUTH_FAILED");
  assert.equal(got.kid, undefined, "a refusal never hands back the new kid");
});

test("a card-level kid edit moves hash but never acting_hash", () => {
  const transparent = cardWithTtsRef("cred://org_conformance/tts_alpha/primary");
  const pinned = cardWithTtsRef("cred://org_conformance/tts_alpha/primary?kid=2");
  assert.notEqual(cardHash(transparent), cardHash(pinned), "ports are covered by hash");
  assert.equal(actingHash(transparent), actingHash(pinned), "ports are not quotable, so acting_hash stays");
});

test("a literal key in a rotation field is refused and classified", () => {
  const ref = "cred://org_conformance/tts_alpha/primary?kid=" + secretShaped();
  assert.equal(validateCredentialRef(ref).ok, false);
  assert.equal(secretKind(ref), "stripe-secret-key");
  const got = resolveCredentialRotation(ref, { keys: [{ kid: 1, state: "active" }] }, "2026-12-14");
  assert.equal(got.ok, false);
  assert.equal(got.code, "ROTATION_MALFORMED");
  assert.equal(got.port_code, "PORT_INVALID_INPUT");
  // A rotation field holding a value is also visible to the whole-document scan.
  const badSlot = { keys: [{ kid: 1, state: "grace", grace_until: secretShaped() }] };
  assert.ok(findSecretMaterial(badSlot).length >= 1);
});

test("the rotation fixture commits no secret-shaped literal", () => {
  const text = read("conformance/providers/rotation.json");
  assert.doesNotMatch(text, /sk_(live|test)_|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/);
  for (const c of [...rotation.cases, ...rotation.bindings]) {
    if (c.ref !== undefined) assert.equal(secretKind(c.ref), null, `${c.name}: literal ref must be clean`);
  }
});
