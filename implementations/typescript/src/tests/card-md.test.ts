/**
 * CARD.md (business-card/0.2) round-trip tests. Run: npm test
 *
 * PY_HASH / PY_ACTING_HASH were computed by the Python swarm's own
 * canonicalizer (json.dumps(sort_keys=True, separators=(",",":")), ensure_ascii).
 * If the cross-language tests pass, the TS compiler and the Python
 * extractor agree byte-for-byte on both hashes.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { canonicalJson, cardHash } = require("../business-md");
const { emitCardMd, actingHash } = require("../card-md");
const { parseCardMd, verifyCardMd } = require("../card-md-parse");
const Ajv = require("ajv/dist/2020");
const addFormats = require("ajv-formats");
const schema = require("../../../../schema/business-card.schema.json");
const conformanceFixture = require("../../../../conformance/fixtures/minimal-card.json");

const PY_HASH = "b106a05d0cccd45bfa836d58e29247ef082b4a6c974ddd26bd99b3d459f836bc";
const PY_ACTING_HASH = "38b4033a969612265050d866ebd83d32b327ee39ce68b89a4c4da8aba05ba3e7";

const CARD = {
  id: "dna_test0001",
  organization_id: "org_demo0001",
  version: 1,
  previous_version: null,
  status: "draft",
  created_at: "2026-10-01T00:00:00Z",
  identity: {
    name: "Harbor & Bean Coffee House",
    tagline: "A cozy neighborhood coffee house — small-batch roasts.",
    elevator_pitch: "Small-batch roasts on the harbor, poured by people who know your name.",
    location: "42 Harbor Lane, Seaside",
    phone: "(555) 010-2030",
    email: "hello@harborandbean.example",
    timezone: "America/New_York",
    website: "https://harborandbean.example",
  },
  voice: {
    tone: ["warm", "playful"],
    personality: "The barista who remembers your order.",
    sample_phrases: ["Your cozy corner on the harbor", "Small-batch, big welcome"],
    donts: ["No corporate speak"],
    lexicon_use: ["cozy", "small-batch"],
    lexicon_never: ["synergy", "leverage"],
  },
  offerings: [
    { name: "Espresso", kind: "drink", orderable: true, price: null, confidence: 0.8 },
    { name: "Pour over", kind: "drink", orderable: true, price: 4.5, confidence: 0.7 },
  ],
  operations: {
    hours: "Mon–Fri 7am–3pm",
    channels: ["phone", "email"],
    delivery_fence: "Seaside downtown",
    human_confirm: ["catering"],
  },
  policies: [{ topic: "Refunds", rule: "ask-human" }],
  handoff: {
    open_hours: "phone (555) 010-2030",
    channel: "phone",
    after_hours: "take a message",
  },
  knowledge: [{ title: "Menu", ref: "https://harborandbean.example/menu", kind: "page", chunks: 4 }],
  strategy: {
    positioning: "The third place on Harbor Lane",
    swot: { strengths: ["Regulars"], threats: ["Chain across the street"] },
  },
  customers: {
    personas: [{ name: "Mara R.", description: "Remote worker", inferred: true }],
  },
  competitors: [{ name: "Big Chain", inferred: true, positioning: "cheaper, faster" }],
  field_provenance: {
    "identity.name": {
      sources: ["index"],
      confidence: 0.85,
      extracted_at: "2026-10-01T00:00:00Z",
      extractor_agent: "extractor:website",
    },
  },
  acting_hash: "38b4033a969612265050d866ebd83d32b327ee39ce68b89a4c4da8aba05ba3e7",
};

const CHANGELOG = ["**v1** (2026-10-01T00:00:00Z): initial extraction — 12 findings"];

function stripMeta(c: any): any {
  const b: any = {};
  for (const k of Object.keys(c)) { if (k !== "hash" && !k.startsWith("_")) b[k] = c[k]; }
  return b;
}

test("cardHash matches the Python swarm canonicalizer", () => {
  assert.equal(cardHash(CARD), PY_HASH);
});

test("actingHash matches the Python swarm canonicalizer", () => {
  assert.equal(actingHash(CARD), PY_ACTING_HASH);
});

test("round-trip: md -> JSON equals the card, both hashes verified", () => {
  const md = emitCardMd(CARD, CHANGELOG);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, v.reason);
  const p = parseCardMd(md);
  assert.equal(canonicalJson(stripMeta(p.card)), canonicalJson(stripMeta(CARD)));
  assert.deepEqual(p.changelog, CHANGELOG);
  assert.equal(p.frontmatter.format, "business-card/0.2");
  assert.equal(p.frontmatter.previous_hash, "none");
  assert.equal(p.frontmatter.hash, "sha256:" + PY_HASH);
  assert.equal(p.frontmatter.acting_hash, "sha256:" + PY_ACTING_HASH);
  assert.equal(p.card.previous_version, null);
});

test("appendix is present but excluded from acting_hash", () => {
  const md = emitCardMd(CARD, CHANGELOG);
  assert.match(md, /## Appendix/);
  assert.match(md, /Not quotable/);
  const before = actingHash(CARD);
  const c2 = JSON.parse(JSON.stringify(CARD));
  c2.competitors.push({ name: "Another Chain", inferred: true });
  c2.strategy.swot.threats.push("rent hike");
  assert.equal(actingHash(c2), before, "appendix edits must not move acting_hash");
  assert.notEqual(cardHash(c2), cardHash(CARD), "full hash must move");
});

test("tampering with the body is detected", () => {
  const md = emitCardMd(CARD, CHANGELOG);
  const tampered = md.replace("**Name:** Harbor & Bean Coffee House", "**Name:** Harbor & Beans Coffee House");
  assert.notEqual(tampered, md);
  const v = verifyCardMd(tampered);
  assert.equal(v.ok, false);
  assert.match(v.reason, /hash mismatch/);
});

test("tampering with acting_hash is detected", () => {
  const md = emitCardMd(CARD, CHANGELOG);
  const tampered = md.replace(
    /^acting_hash: sha256:[0-9a-f]+$/m, "acting_hash: sha256:" + "0".repeat(64));
  const v = verifyCardMd(tampered);
  assert.equal(v.ok, false);
  assert.match(v.reason, /acting_hash mismatch/);
});

test("version chain (previous_version / previous_hash) survives a bump", () => {
  const v2 = JSON.parse(JSON.stringify(CARD));
  v2.id = "dna_test0002";
  v2.version = 2;
  v2.previous_version = 1;
  v2.previous_hash = PY_HASH;
  v2.operations.hours = "Mon–Fri 7am–5pm";
  const md = emitCardMd(v2, CHANGELOG.concat(["**v2** (2026-10-01T01:00:00Z): hours updated (receipt rcpt_x)"]));
  const p = parseCardMd(md);
  assert.equal(p.frontmatter.previous_version, "1");
  assert.equal(p.frontmatter.previous_hash, "sha256:" + PY_HASH);
  assert.equal(p.card.previous_version, 1);
  assert.equal(p.card.previous_hash, PY_HASH);
  assert.equal(p.card.operations.hours, "Mon–Fri 7am–5pm");
  assert.equal(verifyCardMd(md).ok, true);
});

test("round-trip: sound section (assets + staged briefs) survives", () => {
  const c = JSON.parse(JSON.stringify(CARD));
  c.voice.sonic = {
    sonic_logo: {
      description: "Wooden knock, then a warm muted tone",
      asset_ref: null,
      duration_s: 4,
    },
    voice_logo: {
      script: "Welcome to Harbor and Bean Coffee House. Small-batch roasts in Seaside.",
      voice_profile: "avocado_v2:MAI_03",
      asset_ref: "sha256:" + "b".repeat(64),
    },
    ui_sounds: [
      { name: "notification", description: "Soft wooden knock", asset_ref: null },
      { name: "success", description: "Two rising notes", asset_ref: "sha256:" + "c".repeat(64) },
      { name: "error", description: "One low rounded tone", asset_ref: null },
    ],
  };
  const md = emitCardMd(c, CHANGELOG);
  assert.match(md, /```yaml/);
  assert.match(md, /voice_logo: \{state: ready/);
  assert.match(md, /logo: \{state: staged/);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, v.reason);
  const p = parseCardMd(md);
  assert.deepEqual(p.card.voice.sonic, c.voice.sonic);
});

test("round-trip: null price stays null, never invented", () => {
  const md = emitCardMd(CARD, CHANGELOG);
  assert.match(md, /\*\*Espresso\*\* · kind: drink · orderable: yes · price: null · confidence: 0.8/);
  const p = parseCardMd(md);
  assert.equal(p.card.offerings[0].price, null);
  assert.equal(p.card.offerings[1].price, 4.5);
});

test("sound states follow asset existence", () => {
  const c = JSON.parse(JSON.stringify(CARD));
  c.voice.sonic = {
    voice_logo: { script: "Welcome.", voice_profile: "v1", asset_ref: "sha256:" + "d".repeat(64) },
  };
  const md = emitCardMd(c, CHANGELOG);
  assert.match(md, /voice_logo: \{state: ready/);
  assert.match(md, /logo: \{state: staged\}/);
});

test("conformance fixture validates against schema", () => {
  const ajv = new Ajv({ strict: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  const ok = validate(conformanceFixture);
  assert.equal(ok, true, "schema errors: " + JSON.stringify(validate.errors, null, 2));
});

test("minimal valid card validates against schema", () => {
  const ajv = new Ajv({ strict: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  // Minimal card satisfying all schema requirements (required fields + minItems constraints).
  const minimal = {
    id: "dna_schema_test",
    version: 1,
    hash: "a".repeat(64),
    acting_hash: "b".repeat(64),
    status: "draft",
    previous_version: null,
    identity: { name: "Test Business" },
    voice: {
      sample_phrases: ["Come on in.", "Fresh daily.", "Baked this morning."],
    },
  };
  const ok = validate(minimal);
  assert.equal(ok, true, "schema errors: " + JSON.stringify(validate.errors, null, 2));
});

test("canonical JSON escapes DEL (0x7f) exactly as Python's ensure_ascii does", () => {
  assert.equal(canonicalJson({ s: "a\u007fb\u0001" }), '{"s":"a\\u007fb\\u0001"}');
});

test("legacy 0.1 repeated Don't bullets accumulate instead of overwriting", () => {
  const md = [
    "---",
    "format: business-card/0.1",
    "id: dna_legacy",
    "version: 1",
    "hash: sha256:" + "a".repeat(64),
    "acting_hash: sha256:" + "b".repeat(64),
    "organization_id: org_demo0001",
    "status: draft",
    "updated: 2026-10-01T00:00:00Z",
    "---",
    "",
    "# Legacy Diner",
    "",
    "## Voice",
    "- **Tone:** warm",
    "- **Don't:** Never upsell.",
    "- **Don't:** Never rush.",
    "- **Don't:** Never lie.",
    "",
  ].join("\n");
  const p = parseCardMd(md);
  assert.deepEqual(p.card.voice.donts, ["Never upsell.", "Never rush.", "Never lie."]);
});

test("round-trip: handoff when survives", () => {
  const card = { ...CARD, handoff: { when: "after 10pm", channel: "phone" } };
  const md = emitCardMd(card as any, CHANGELOG);
  assert.match(md, /\*\*When:\*\* after 10pm/);
  const p = parseCardMd(md);
  assert.equal(p.card.handoff.when, "after 10pm");
  assert.equal(p.card.handoff.channel, "phone");
});

test("legacy tolerance: singular Channel and @1 anchor suffixes", () => {
  const md = [
    "---",
    "format: business-card/0.1",
    "id: dna_legacy2",
    "version: 1",
    "hash: sha256:" + "a".repeat(64),
    "acting_hash: sha256:" + "b".repeat(64),
    "organization_id: org_demo0001",
    "status: draft",
    "updated: 2026-10-01T00:00:00Z",
    "---",
    "",
    "# Legacy Pizza",
    "",
    "## Identity",
    "- **Name:** Legacy Pizza",
    "<!-- machine:identity_value@1 {\"key\":\"website\",\"text\":\"https://legacy.example\"} -->",
    "",
    "## Operations",
    "- **Hours:** 11-10",
    "- **Channel:** phone",
    "<!-- machine:channel@1 {\"name\":\"phone\"} -->",
    "",
    "## Offer",
    "- **Pie** · kind: food · orderable: yes · price: null · confidence: 0.5",
    "<!-- machine:offering@1 {\"name\":\"Pie\",\"kind\":\"food\",\"price\":null,\"orderable\":true,\"confidence\":0.5} -->",
    "",
  ].join("\n");
  const p = parseCardMd(md);
  assert.deepEqual(p.card.operations.channels, ["phone"]);
  assert.equal(p.card.identity.website, "https://legacy.example");
  assert.equal(p.card.offerings[0].name, "Pie");
  assert.equal(p.card.offerings[0].price, null);
});

test("round-trip: provider ports survive Markdown and stay out of acting_hash", () => {
  const ports = {
    model: {
      capabilities: ["model.generate"],
      providers: [
        { id: "model_alpha", version: "3.2.0", credential_ref: "cred://org_demo0001/model_alpha/primary", priority: 1 },
      ],
      required: true,
    },
  };
  const before = actingHash(CARD as any);
  const md = emitCardMd({ ...CARD, ports } as any, CHANGELOG);
  assert.match(md, /### Ports/);
  assert.match(md, /machine:ports \{/);
  assert.doesNotMatch(md, /sk-live/);
  const p = parseCardMd(md);
  assert.deepEqual(p.card.ports, ports);
  assert.equal(actingHash(p.card), before, "ports must not move the quotable surface");
  assert.equal(verifyCardMd(md).ok, true);
});

test("operations: every documented key keeps its own spelling", () => {
  const card = {
    ...CARD,
    operations: {
      hours: "9-5",
      channels: ["phone"],
      catering: "yes, with notice",
      catering_lead_time: "48h",
      human_confirm: ["refunds"],
      requires_human_confirm: ["catering"],
      response_sla: "within 24 hours",
      pipeline_stages: ["new", "booked"],
      systems: ["square"],
      notes: "back door open",
    },
  };
  const md = emitCardMd(card as any, CHANGELOG);
  assert.match(md, /\*\*Catering:\*\* yes, with notice/);
  assert.match(md, /\*\*Catering lead time:\*\* 48h/);
  assert.match(md, /\*\*Human confirm:\*\* refunds/);
  assert.match(md, /\*\*Requires human confirm:\*\* catering/);
  assert.match(md, /\*\*Response SLA:\*\* within 24 hours/);
  assert.match(md, /\*\*Pipeline stages:\*\* new, booked/);
  const p = parseCardMd(md);
  assert.deepEqual(p.card.operations, card.operations);
});

test("round-trip: networks, infrastructure, ports and free-form appendix survive", () => {
  const card = {
    ...CARD,
    networks: { voice: { protocol: "meshenger", public_key: "a".repeat(64), addresses: ["100.64.0.1"] } },
    infrastructure: { deployments: [{ id: "prod-1", provider: "hostinger", sandbox: "docker+gvisor" }] },
    appendix: { inferred_competitors: ["Chain Diner"], review_themes: ["coffee"] },
  };
  const md = emitCardMd(card as any, CHANGELOG);
  assert.match(md, /### Networks/);
  assert.match(md, /### Infrastructure/);
  assert.match(md, /machine:networks \{/);
  assert.match(md, /machine:appendix \{/);
  const p = parseCardMd(md);
  assert.deepEqual(p.card.networks, card.networks);
  assert.deepEqual(p.card.infrastructure, card.infrastructure);
  assert.deepEqual(p.card.appendix, card.appendix);
  assert.equal(verifyCardMd(md).ok, true);
});

test("round-trip: a legacy top-level sound map normalizes into voice.sonic", () => {
  const card: any = { ...CARD };
  delete card.voice;
  card.voice = { tone: ["warm"] };
  card.sound = { voice_logo: { state: "ready", line: "Hello.", voice: "v1", asset: "sha256:" + "b".repeat(64) } };
  const md = emitCardMd(card, CHANGELOG);
  assert.match(md, /## Sound/);
  const p = parseCardMd(md);
  assert.equal(p.card.sound, undefined);
  // Legacy display keys normalize to the canonical voice.sonic JSON keys;
  // the data itself must survive in full.
  assert.deepEqual(p.card.voice.sonic, {
    voice_logo: {
      script: "Hello.",
      voice_profile: "v1",
      asset_ref: "sha256:" + "b".repeat(64),
    },
  });
});

test("round-trip: canonical voice.sonic keeps its keys and states", () => {
  const card: any = {
    ...CARD,
    voice: {
      ...CARD.voice,
      sonic: {
        sonic_logo: { description: "wooden knock", duration_s: 3 },
        voice_logo: { script: "Welcome to Harbor & Bean.", asset_ref: "sha256:" + "c".repeat(64) },
        ui_sounds: [{ name: "error", description: "low rounded tone", asset_ref: null }],
      },
    },
  };
  const md = emitCardMd(card, CHANGELOG);
  assert.match(md, /logo: \{state: staged, brief: "wooden knock", seconds: 3\}/);
  assert.match(md, /voice_logo: \{state: ready, line: "Welcome to Harbor & Bean\."/);
  const p = parseCardMd(md);
  assert.deepEqual(p.card.voice.sonic, card.voice.sonic);
});

test("tier owner view carries top-level appendix content", () => {
  const { tierViews } = require("../tiers");
  const card = {
    ...CARD,
    competitors: [{ name: "Chain Diner", inferred: true }],
    insights: [{ title: "Themes", detail: "Regulars" }],
  };
  const views = tierViews(card as any);
  assert.deepEqual(views.owner.competitors, card.competitors);
  assert.deepEqual(views.owner.insights, card.insights);
  assert.equal(views.public.competitors, undefined, "appendix content never reaches the public view");
  const { canonicalJson } = require("../business-md");
  assert.ok(
    canonicalJson(views.public).length <= canonicalJson(views.authorized).length &&
      canonicalJson(views.authorized).length <= canonicalJson(views.owner).length
  );
});

test("emitted cards verify when the card uses the legacy identity.address key", () => {
  const card: any = { ...CARD, identity: { ...CARD.identity, address: "1 Conformance Way" } };
  delete card.identity.location;
  const md = emitCardMd(card, CHANGELOG);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, `a freshly emitted card must verify: ${v.reason}`);
  assert.equal(v.card.identity.location, "1 Conformance Way");
});

test("emitted cards verify when the card uses the legacy top-level sound key", () => {
  const card: any = { ...CARD, voice: { ...CARD.voice } };
  delete card.voice.sonic;
  card.sound = { voice_logo: { line: "Welcome.", voice: "v1", asset: "sha256:" + "d".repeat(64) } };
  const md = emitCardMd(card, CHANGELOG);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, `a freshly emitted card must verify: ${v.reason}`);
  assert.equal(v.card.sound, undefined);
  assert.equal(v.card.voice.sonic.voice_logo.script, "Welcome.");
});

test("a structured changelog is hashed, emitted and restored", () => {
  const card: any = {
    ...CARD,
    changelog: [{ at: "2026-10-03T00:00:00Z", by: "conformance", change: "v1 seeded", version: 1 }],
  };
  const md = emitCardMd(card, []);
  assert.match(md, /- 2026-10-03T00:00:00Z · v1 · conformance · v1 seeded/);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, v.reason);
  assert.deepEqual(v.card.changelog, card.changelog);
});

test("a plain-string changelog is render-only and still verifies", () => {
  const card: any = { ...CARD, changelog: ["v1 initial", "v2 added catering"] };
  const md = emitCardMd(card, []);
  assert.match(md, /- v1 initial/);
  const v = verifyCardMd(md);
  assert.equal(v.ok, true, `render-only entries must not break verification: ${v.reason}`);
  assert.equal(v.card.changelog, undefined);
  assert.deepEqual(parseCardMd(md).changelog, ["v1 initial", "v2 added catering"]);
});

test("checkSecrets: the emitter refuses a secret-shaped card when asked", () => {
  const card: any = { ...CARD };
  card.knowledge = [{ title: "Ops", detail: "token " + ["sk", "live", "abcdef123456"].join("_") }];

  // Default stays total: a renderer must be able to write back what it read.
  assert.ok(emitCardMd(card, CHANGELOG).includes("## Knowledge"));

  assert.throws(
    () => emitCardMd(card, CHANGELOG, { checkSecrets: true }),
    /refusing to render secret-shaped content at \$.knowledge/
  );
});
