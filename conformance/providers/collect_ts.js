#!/usr/bin/env node
/**
 * provider-ports case collector (TypeScript side).
 *
 * Emits, as one JSON document, what the TypeScript implementation answers
 * for every case in conformance/providers/cases.json. The Python check
 * (conformance/check_provider_parity.py) computes the same answers and
 * compares them, so a divergence fails the build instead of hiding.
 *
 * Requires a prior `npm run build` (the parity check does it).
 */
"use strict";
const cases = require("./cases.json");
const example = require("./manifest.example.json");
const replacement = require("./replacement.json");
const rotation = require("./rotation.json");
const pp = require("../../implementations/typescript/dist/provider-ports.js");
const { resolveCase, project } = require("./replacement_cases.js");

const refValues = [...cases.credential_refs.valid, ...cases.credential_refs.invalid].map(
  (c) => c.value
);
const manifestDocs = [
  ...cases.manifests.valid,
  ...cases.manifests.invalid.map((c) => c.manifest),
  example,
];
const portsDocs = [...cases.ports.valid, ...cases.ports.invalid.map((c) => c.ports)];

// Rotation cases may carry ref_parts instead of a literal ref, so a
// secret-shaped negative case never appears as a literal in the fixture.
const refOf = (c) => (c.ref !== undefined ? c.ref : (c.ref_parts || []).join(""));

const probeStrings = [
  "sk-proj-abcdefghijklmnop1234",
  "haircut, coffee",
  "Bearer abcdef123456",
  "-----BEGIN RSA PRIVATE KEY-----",
  "AKIAABCDEFGHIJKLMNOP",
];

const out = {
  refs: refValues.map((v) => pp.validateCredentialRef(v)),
  manifests: manifestDocs.map((m) => pp.validateProviderManifest(m)),
  ports: portsDocs.map((p) => pp.validatePorts(p)),
  errors: cases.errors.map((c) => pp.normalizeProviderError(c.input)),
  secretPaths: [
    ...cases.ports.invalid.map((c) => pp.findSecretMaterial(c.ports)),
    ...cases.manifests.invalid.map((c) => pp.findSecretMaterial(c.manifest)),
  ],
  secretKinds: probeStrings.map((v) => pp.secretKind(v)),
  rotation: rotation.cases.map((c) =>
    pp.resolveCredentialRotation(refOf(c), c.slot, c.now)
  ),
  rotationBindings: rotation.bindings.map((c) =>
    pp.validateRotationBinding(refOf(c), c.manifest)
  ),
  replacement: replacement.cases.map((c) => {
    const { entries, manifests } = resolveCase(c, replacement);
    return project(pp.selectProvider(c.port, c.required, entries, manifests));
  }),
};

process.stdout.write(JSON.stringify(out, null, 1) + "\n");
