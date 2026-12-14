/**
 * Replacement-case resolver (shared by the TypeScript suite and the parity
 * collector).
 *
 * A case names fixture manifests by key and may pin an entry to the hash of a
 * different fixture manifest. Resolving here keeps the two runners from
 * disagreeing about what a case means.
 */
"use strict";
const { manifestContractHash } = require("../../implementations/typescript/dist/provider-ports.js");

function resolveCase(caseDoc, fixtures) {
  const manifests = {};
  for (const [providerId, key] of Object.entries(caseDoc.manifests || {})) {
    manifests[providerId] = fixtures.manifests[key];
  }
  const pins = caseDoc.pin_from || {};
  const entries = (caseDoc.entries || []).map((entry) => {
    const copy = { ...entry };
    if (pins[copy.id]) copy.manifest_hash = manifestContractHash(fixtures.manifests[pins[copy.id]]);
    return copy;
  });
  return { entries, manifests };
}

function project(result) {
  return {
    ok: !!result.ok,
    selected: result.ok ? result.provider.id : null,
    code: result.ok ? null : result.error.code,
    retryable: result.ok ? null : result.error.retryable,
    skipped: result.reasons.length,
    reasonCodes: result.reasons.map((r) => r.code),
    detailsPresent: result.reasons.every((r) => typeof r.detail === "string" && r.detail.length > 0),
    hasMessage: result.ok ? null : typeof result.error.message === "string" && result.error.message.length > 0,
  };
}

module.exports = { resolveCase, project };
