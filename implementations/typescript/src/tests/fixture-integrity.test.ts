/**
 * Conformance fixtures must prove their own stored hashes.
 * Run: npm test
 *
 * Wave 4 §1: a clean-install test found that corrupting a fixture's `hash`
 * still left the suite green, because tests use fixtures as inputs and the
 * emitter recomputes hashes on the way out. A fixture whose stored hash is
 * wrong is a broken conformance document that would be read as valid by every
 * consumer that trusts the envelope. This test pins the envelope itself, so a
 * corrupted fixture fails loudly instead of being silently ignored.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { cardHash } = require("../business-md");
const { actingHash } = require("../card-md");

const ROOT = path.resolve(__dirname, "../../../..");
const FIXTURES = path.join(ROOT, "conformance/fixtures");

const HEX64 = /^[0-9a-f]{64}$/;

test("every conformance fixture carries a hash that reproduces", () => {
  const files = fs
    .readdirSync(FIXTURES)
    .filter((name: string) => name.endsWith(".json"))
    .sort();
  // A deleted fixture must not shrink the suite to zero checks silently.
  assert.ok(files.length >= 2, "expected at least the minimal and tiered fixtures, saw " + files.length);

  for (const name of files) {
    const card = JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
    assert.equal(typeof card.id, "string", `${name}: missing id`);
    assert.match(card.hash, HEX64, `${name}: stored hash is not sha256 hex`);
    assert.match(card.acting_hash, HEX64, `${name}: stored acting_hash is not sha256 hex`);
    assert.equal(card.hash, cardHash(card), `${name}: stored hash does not match the fixture (broken fixture)`);
    assert.equal(
      card.acting_hash,
      actingHash(card),
      `${name}: stored acting_hash does not match the fixture (broken fixture)`
    );
  }
});
