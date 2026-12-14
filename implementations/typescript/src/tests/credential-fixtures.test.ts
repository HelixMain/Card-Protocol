/**
 * Fixtures must prove themselves against the credential tools.
 * Run: npm test
 *
 * Wave 3 §2: the repo-wide secret scan proves no literal secret is committed.
 * This test is the other half: every credential-shaped value we publish as an
 * EXAMPLE must pass the same validator an adapter runs at load time, and every
 * value the validator refuses must be a declared negative case. A fixture that
 * only looks valid is a bug waiting for the first integrator to copy it.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const {
  validateCredentialRef,
  findSecretMaterial,
  validatePorts,
} = require("../provider-ports");

const ROOT = path.resolve(__dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const json = (rel: string) => JSON.parse(read(rel));

/** Every string in a JSON document, at any depth. */
function strings(value: any, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) strings(v as any, out);
  return out;
}

const POSITIVE_FIXTURES = [
  "conformance/fixtures/minimal-card.json",
  "conformance/fixtures/tiered-card.json",
  "conformance/providers/replacement.json",
  "conformance/providers/manifest.example.json",
];

test("every published credential reference in the fixtures validates", () => {
  let checked = 0;
  for (const rel of POSITIVE_FIXTURES) {
    const refs = strings(json(rel)).filter((s) => s.startsWith("cred://"));
    for (const ref of refs) {
      const r = validateCredentialRef(ref);
      assert.equal(r.ok, true, `${rel}: ${ref} rejected (${r.code}: ${r.reason})`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `expected the fixtures to exercise credential refs, saw ${checked}`);
});

test("no positive fixture carries secret material anywhere in the document", () => {
  for (const rel of POSITIVE_FIXTURES) {
    assert.deepEqual(findSecretMaterial(json(rel)), [], `${rel} carries secret-shaped data`);
  }
});

test("the tiered fixture's ports map passes the port validator", () => {
  const card = json("conformance/fixtures/tiered-card.json");
  const r = validatePorts(card.ports);
  assert.equal(r.ok, true, `ports rejected: ${r.code}: ${r.reason}`);
});

test("every refused reference in cases.json is a declared negative case", () => {
  const cases = json("conformance/providers/cases.json");
  const refOf = (e: any) => (typeof e === "string" ? e : e.value);
  const valid: string[] = cases.credential_refs.valid.map(refOf);
  const invalid: string[] = cases.credential_refs.invalid.map(refOf);

  // The lists themselves must agree with the validator, so a case cannot
  // drift into the wrong section.
  for (const ref of valid)
    assert.equal(validateCredentialRef(ref).ok, true, `valid list: ${ref} is refused`);
  for (const ref of invalid)
    assert.equal(validateCredentialRef(ref).ok, false, `invalid list: ${ref} is accepted`);
  assert.ok(valid.length >= 5 && invalid.length >= 5);

  // A ref may also appear as the input of a ports or manifest case. It is
  // allowed to fail only when that case says so.
  const refused = new Set(invalid);
  const collectRefusedInputs = (node: any) => {
    if (Array.isArray(node)) return node.forEach(collectRefusedInputs);
    if (!node || typeof node !== "object") return;
    if (node.expect && node.expect.ok === false && node.input !== undefined)
      for (const s of strings(node.input)) if (s.startsWith("cred://")) refused.add(s);
    for (const v of Object.values(node)) collectRefusedInputs(v);
  };
  collectRefusedInputs(cases);

  for (const ref of new Set(strings(cases).filter((s) => s.startsWith("cred://")))) {
    const ok = validateCredentialRef(ref).ok;
    if (!ok)
      assert.equal(
        refused.has(ref),
        true,
        `${ref} is refused by the validator but no case declares it invalid`
      );
  }
});

test("a credential reference never carries a secret, not even a shaped one", () => {
  // The validator's whole job: reference, not value. These shapes are built
  // from parts on purpose: a literal key prefix in source would be a real hit
  // for conformance/scan_secrets.py, and allow-listing the one file whose job
  // is to hold shaped strings is how a scanner rots.
  const shaped = [
    "cred://org_x/tts_a/primary?token=abc",
    "cred://org_x/tts_a/" + ["sk", "live", "abcdef123456"].join("_"),
    "cred://org_x/" + "tts_a/" + "primary?kid=1&kid=2",
  ];
  for (const ref of shaped) {
    const r = validateCredentialRef(ref);
    assert.equal(r.ok, false, `${ref} should be refused`);
  }
});
