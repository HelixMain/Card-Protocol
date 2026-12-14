/**
 * provider-ports conformance. Run: npm test
 *
 * The shared case file conformance/providers/cases.json is the contract:
 * the Python mirror (conformance/check_provider_parity.py) runs the same
 * file, and this suite cross-checks the hand-written validators against
 * the JSON Schemas so the two can never drift silently.
 *
 * Cases cover all six normalized error codes (spec §8), credential
 * references that must be accepted and rejected (§7), valid and invalid
 * provider manifests (§4), and card `ports` bindings (§3).
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Ajv = require("ajv/dist/2020");
const addFormats = require("ajv-formats");

const {
  normalizeProviderError,
  validateCredentialRef,
  validateProviderManifest,
  validatePorts,
  findSecretMaterial,
  secretKind,
  selectProvider,
  PROVIDER_PORTS,
  AUTH_INTERFACE_KINDS,
  NORMALIZED_ERROR_CODES,
} = require("../provider-ports");

const cases = require("../../../../conformance/providers/cases.json");
const cardSchema = require("../../../../schema/business-card.schema.json");
const manifestSchema = require("../../../../schema/provider-manifest.schema.json");
const errorSchema = require("../../../../schema/provider-error.schema.json");
const manifestExample = require("../../../../conformance/providers/manifest.example.json");

const HEX = "a".repeat(64);

function wrapCard(ports: any) {
  return {
    id: "dna_ports_conformance",
    version: 1,
    previous_version: null,
    hash: HEX,
    acting_hash: HEX,
    status: "draft",
    identity: { name: "Ports Conformance" },
    ports,
  };
}

const ajv = new Ajv({ strict: false, allowUnionTypes: true });
addFormats(ajv);
const validateCard = ajv.compile(cardSchema);
const validateManifest = ajv.compile(manifestSchema);
const validateError = ajv.compile(errorSchema);

test("case file declares the whole provider surface", () => {
  assert.equal(PROVIDER_PORTS.length, 10);
  assert.equal(NORMALIZED_ERROR_CODES.length, 6);
  assert.equal(AUTH_INTERFACE_KINDS.length, 9);
  assert.ok(cases.credential_refs.valid.length >= 3);
  assert.ok(cases.credential_refs.invalid.length >= 5);
  assert.equal(cases.errors.length, NORMALIZED_ERROR_CODES.length + 10);
});

for (const c of cases.credential_refs.valid) {
  test(`credential ref accepted: ${c.value}`, () => {
    const r = validateCredentialRef(c.value);
    assert.equal(r.ok, true, r.errors.join("; "));
  });
}

for (const c of cases.credential_refs.invalid) {
  test(`credential ref rejected: ${c.reason}`, () => {
    const r = validateCredentialRef(c.value);
    assert.equal(r.ok, false, `should have rejected ${c.value}`);
    assert.ok(r.errors.length > 0);
  });
}

for (const c of cases.errors) {
  test(`normalized error: ${c.name}`, () => {
    assert.deepEqual(normalizeProviderError(c.input), c.expect);
    assert.equal(validateError({ ...c.expect, port: "speech" }), true);
  });
}

test("every normalized code is exercised at least once", () => {
  const seen = new Set(cases.errors.map((c: any) => c.expect.code));
  for (const code of NORMALIZED_ERROR_CODES) assert.ok(seen.has(code), `missing case for ${code}`);
});

for (const [i, m] of cases.manifests.valid.entries()) {
  test(`valid manifest ${i + 1} passes both validator and schema`, () => {
    const r = validateProviderManifest(m);
    assert.equal(r.ok, true, r.errors.join("; "));
    assert.equal(validateManifest(m), true, JSON.stringify(validateManifest.errors));
  });
}

for (const c of cases.manifests.invalid) {
  test(`invalid manifest: ${c.name}`, () => {
    const r = validateProviderManifest(c.manifest);
    assert.equal(r.ok, false, `${c.reason} should have failed`);
    // Cross-field rules the JSON Schema cannot express are validator-only;
    // the case file marks them so schema agreement stays meaningful.
    if (c.schema_visible !== false) {
      assert.equal(validateManifest(c.manifest), false, "schema must agree with the validator");
    }
  });
}

test("the shipped manifest example is valid", () => {
  const r = validateProviderManifest(manifestExample);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(validateManifest(manifestExample), true);
});

for (const [i, ports] of cases.ports.valid.entries()) {
  test(`valid card ports ${i + 1} passes validator and schema`, () => {
    const r = validatePorts(ports);
    assert.equal(r.ok, true, r.errors.join("; "));
    const card = wrapCard(ports);
    assert.equal(validateCard(card), true, JSON.stringify(validateCard.errors));
  });
}

for (const c of cases.ports.invalid) {
  test(`invalid card ports: ${c.name}`, () => {
    const r = validatePorts(c.ports);
    assert.equal(r.ok, false, `${c.reason} should have failed`);
    assert.equal(validateCard(wrapCard(c.ports)), false, "schema must agree with the validator");
  });
}

test("inline secrets are found where the schema alone cannot see them", () => {
  const dirty = cases.ports.invalid.find((c: any) => c.name === "provider secret inline");
  const found = findSecretMaterial(dirty.ports);
  assert.ok(found.length > 0, "the literal key must be reported");
  assert.ok(found.some((p: string) => p.includes("api_key")));
  assert.equal(secretKind("sk_live_abcdef123456"), "stripe-secret-key");
  assert.equal(secretKind("haircut, coffee"), null);
});

test("a clean card is not flagged by the secret scan", () => {
  const clean = wrapCard(cases.ports.valid[0]);
  clean.ports.speech.providers[0].manifest_hash = HEX;
  const found = findSecretMaterial(clean);
  assert.deepEqual(found, []);
});

test("credential refs never accept a bare secret in any segment", () => {
  const refs = [
    "cred://org_demo0001/tts_acme/primary?token=abc",
    "cred://org_demo0001/AKIAABCDEFGHIJKLMNOP/primary",
    "cred://org_demo0001/tts_acme/primary-----BEGIN PRIVATE KEY-----",
  ];
  for (const ref of refs) assert.equal(validateCredentialRef(ref).ok, false, ref);
});

test("amendment 1 canonical capabilities select under their own port", () => {
  const byId: Record<string, any> = {};
  for (const id of ["web_fetch_local", "vision_ocr_local", "render_media_premium"]) {
    byId[id] = cases.manifests.valid.find((m: any) => m.id === id);
    assert.ok(byId[id], `missing valid manifest fixture ${id}`);
  }
  const entry = (id: string) => [{ id, version: "1.0.0" }];

  assert.ok(PROVIDER_PORTS.includes("web"));
  assert.equal(
    validateError({ code: "PORT_TIMEOUT", port: "web", retryable: true, capability: "web.fetch" }),
    true,
    "the error envelope accepts the web port"
  );

  // web is the new port; its adapter is selected by web.fetch.
  const web = selectProvider("web", ["web.fetch"], entry("web_fetch_local"), byId);
  assert.equal(web.ok, true, JSON.stringify(web.error));
  assert.equal(web.manifest.port, "web");

  // model: one adapter declares both vision and OCR.
  const model = selectProvider("model", ["model.vision", "model.ocr"], entry("vision_ocr_local"), byId);
  assert.equal(model.ok, true, JSON.stringify(model.error));

  // avatar_render: upscale and lip_sync are capabilities of the existing port.
  const render = selectProvider(
    "avatar_render",
    ["avatar_render.upscale", "avatar_render.lip_sync"],
    entry("render_media_premium"),
    byId
  );
  assert.equal(render.ok, true, JSON.stringify(render.error));

  // A capability the adapter does not declare is refused, not degraded.
  const missing = selectProvider(
    "avatar_render",
    ["avatar_render.lip_sync", "avatar_render.animate"],
    entry("render_media_premium"),
    byId
  );
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "PORT_UNSUPPORTED_CAPABILITY");
  assert.equal(missing.error.retryable, false);
});
