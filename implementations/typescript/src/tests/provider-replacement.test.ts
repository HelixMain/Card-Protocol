/**
 * Provider replacement conformance. Run: npm test
 *
 * Wave 2 §1: a card names a port and what it needs; the platform picks an
 * adapter that provably covers it. Swapping an implementation that declares
 * the same port and capability names must leave the card byte-identical
 * (hash, acting_hash, ports appendix). An adapter that cannot cover a
 * required capability must be refused with PORT_UNSUPPORTED_CAPABILITY, not
 * silently degraded.
 *
 * The shared cases live in conformance/providers/replacement.json and are
 * also run by conformance/check_provider_parity.py.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fixtures = require("../../../../conformance/providers/replacement.json");
const { resolveCase, project } = require("../../../../conformance/providers/replacement_cases.js");
const { manifestContractHash, selectProvider, validatePorts } = require("../provider-ports");
const { emitCardMd, actingHash } = require("../card-md");
const { cardHash } = require("../business-md");
const { tierViews } = require("../tiers");

const PORTS_ANCHOR = /<!-- machine:ports (\{.*\}) -->/;

function portAnchor(md: string): string {
  const m = md.match(PORTS_ANCHOR);
  assert.ok(m, "emitted card must carry the ports appendix anchor");
  return m![1];
}

function cardWithPin() {
  const card = JSON.parse(JSON.stringify(fixtures.card));
  card.ports.speech.providers[0].manifest_hash = manifestContractHash(
    fixtures.manifests.A_tts_alpha_v1
  );
  return card;
}

test("replacement fixture card and bindings validate", () => {
  const card = cardWithPin();
  const r = validatePorts(card.ports);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(validatePorts(fixtures.card.ports).ok, true);
});

for (const c of fixtures.cases) {
  test(`replacement case: ${c.name}`, () => {
    const { entries, manifests } = resolveCase(c, fixtures);
    const got = project(selectProvider(c.port, c.required, entries, manifests));
    assert.equal(got.ok, c.expect.ok);
    if (c.expect.ok) {
      assert.equal(got.selected, c.expect.selected);
      assert.equal(got.skipped, c.expect.skipped || 0);
    } else {
      assert.equal(got.code, c.expect.code);
      assert.equal(got.retryable, c.expect.retryable);
      assert.equal(got.hasMessage, true);
    }
    assert.equal(got.detailsPresent, true);
  });
}

test("swapping an implementation leaves the card untouched", () => {
  const card = cardWithPin();
  const before = {
    md: emitCardMd(JSON.parse(JSON.stringify(card)), []),
    hash: cardHash(card),
    acting: actingHash(card),
  };
  assert.equal(before.hash, cardHash(card));

  const baseline = selectProvider(
    "speech",
    fixtures.card.ports.speech.capabilities,
    card.ports.speech.providers.slice(0, 1),
    { tts_alpha: fixtures.manifests.A_tts_alpha_v1 }
  );
  assert.equal(baseline.ok, true);

  const rebuilt = selectProvider(
    "speech",
    fixtures.card.ports.speech.capabilities,
    card.ports.speech.providers.slice(0, 1),
    { tts_alpha: fixtures.manifests.A2_tts_alpha_rebuilt }
  );
  assert.equal(rebuilt.ok, true, "a rebuilt implementation with the same manifest contract still serves the port");

  const after = {
    md: emitCardMd(JSON.parse(JSON.stringify(card)), []),
    hash: cardHash(card),
    acting: actingHash(card),
  };
  assert.equal(after.md, before.md, "selection must not mutate the card");
  assert.equal(after.hash, before.hash, "card hash unchanged");
  assert.equal(after.acting, before.acting, "acting_hash unchanged");
  assert.equal(portAnchor(after.md), portAnchor(before.md), "ports appendix unchanged");
});

test("binding another provider moves hash but not the quotable surface", () => {
  const cardA = cardWithPin();
  const cardB = JSON.parse(JSON.stringify(cardA));
  cardB.ports.speech.providers = [
    {
      credential_ref: "cred://org_conformance/tts_beta/primary",
      id: "tts_beta",
      priority: 1,
      version: "2.1.0",
    },
  ];

  assert.notEqual(cardHash(cardA), cardHash(cardB), "a different binding is different operator data");
  assert.equal(actingHash(cardA), actingHash(cardB), "acting_hash must not move");
  assert.deepEqual(tierViews(cardA).public, tierViews(cardB).public, "public view must not move");
  assert.notDeepEqual(tierViews(cardA).authorized, tierViews(cardB).authorized);
  assert.notEqual(portAnchor(emitCardMd(cardA, [])), portAnchor(emitCardMd(cardB, [])));
});

test("an adapter that cannot cover the requirement is refused, card intact", () => {
  const card = cardWithPin();
  const snapshot = JSON.stringify(card);
  const got = selectProvider(
    "speech",
    ["speech.synthesize"],
    [{ credential_ref: "cred://org_conformance/tts_gamma/primary", id: "tts_gamma", version: "0.3.0" }],
    { tts_gamma: fixtures.manifests.C_tts_gamma_partial }
  );
  assert.equal(got.ok, false);
  assert.equal(got.error.code, "PORT_UNSUPPORTED_CAPABILITY");
  assert.equal(got.error.retryable, false);
  assert.equal(JSON.stringify(card), snapshot, "a refusal must not edit the card");
  assert.equal(
    emitCardMd(card, []).includes("tts_gamma"),
    false,
    "a refused adapter must not leak into the card"
  );
});
