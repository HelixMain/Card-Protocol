/**
 * provider-ports — business-card/0.2 provider port surface.
 *
 * Implements spec/provider-ports-0.2.md:
 *   §3  port bindings in the card (`ports`, authorized tier, references only)
 *   §4  universal provider manifest (provider-manifest/0.2)
 *   §5  capability declarations (port-scoped names)
 *   §6  auth interface kinds
 *   §7  credential references (reference-only token, never a secret)
 *   §8  error taxonomy (six normalized codes, one envelope)
 *
 * Two rules drive everything here:
 *   1. The card core never names a provider's field. Adapters declare; the
 *      card references. Provider-specific configuration stays in the
 *      manifest's namespaced `extensions` bag.
 *   2. A credential reference is a pointer, not a value. Anything that
 *      looks like a literal key is rejected, never repaired.
 */

import { createHash } from "crypto";
import { canonicalJson } from "./business-md";

export const PROVIDER_PORTS = [
  "telephony",
  "mesh",
  "realtime_media",
  "avatar_dna",
  "avatar_render",
  "speech",
  "model",
  "memory",
  "identity",
  "web",
] as const;

export type ProviderPort = (typeof PROVIDER_PORTS)[number];

export const AUTH_INTERFACE_KINDS = [
  "none",
  "api_key",
  "bearer_token",
  "oauth2_client_credentials",
  "oauth2_authorization_code",
  "signed_request",
  "mtls",
  "device_pairing",
  "session_cookie",
] as const;

export type AuthInterfaceKind = (typeof AUTH_INTERFACE_KINDS)[number];

export const NORMALIZED_ERROR_CODES = [
  "PORT_AUTH_FAILED",
  "PORT_RATE_LIMITED",
  "PORT_TIMEOUT",
  "PORT_UNSUPPORTED_CAPABILITY",
  "PORT_INVALID_INPUT",
  "PORT_PROVIDER_ERROR",
] as const;

export type NormalizedErrorCode = (typeof NORMALIZED_ERROR_CODES)[number];

/** Capability names are port-scoped: `<port>.<verb>[.<noun>]`. */
const CAPABILITY_RE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/;
const PROVIDER_ID_RE = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;
const SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$/;
const PORT_RE = /^(telephony|mesh|realtime_media|avatar_dna|avatar_render|speech|model|memory|identity|web|x-[a-z0-9]+(-[a-z0-9]+)*)$/;
const CRED_REF_RE =
  /^cred:\/\/(org|agent|user)_[A-Za-z0-9][A-Za-z0-9_-]{2,63}\/[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]\/[a-z][a-z0-9_-]{1,31}(\?(kid=[0-9]{1,9}(&rot=[0-9]{4}-[0-9]{2}-[0-9]{2})?|rot=[0-9]{4}-[0-9]{2}-[0-9]{2}(&kid=[0-9]{1,9})?))?$/;

/**
 * Known secret prefixes and shapes. Deliberately small and specific: this is
 * the "reject obvious literal keys" gate, not an entropy oracle. A false
 * positive here costs a user a re-paste; a false negative leaks a key.
 */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "pem-private-key"],
  [/\bsk-[A-Za-z0-9_-]{16,}/, "sk-prefixed-key"],
  [/\bsk_(live|test)_[A-Za-z0-9]{8,}/, "stripe-secret-key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "aws-access-key-id"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/, "github-token"],
  [/\bxox[abposr]-[A-Za-z0-9-]{8,}/, "slack-token"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "google-api-key"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./, "jwt"],
  [/\bBearer\s+[A-Za-z0-9._-]{10,}/, "bearer-token"],
  [/\b[bB]asic\s+[A-Za-z0-9+/=]{12,}/, "basic-auth-blob"],
  [/\bAccountKey=[A-Za-z0-9+/=]{20,}/, "azure-account-key"],
];

/** Key names that must never carry a value in a card or a manifest. */
const SECRET_KEY_RE =
  /^(api_?key|secret|client_secret|token|access_token|refresh_token|password|passwd|private_key|secret_key|access_key|session_key|credentials?)$/i;

const SECRET_CONTEXT_RE = /(?:^|[._-])secret(?:[._-]|$)|(?:^|[._-])private_key(?:$|[._-])/i;

export interface CheckResult {
  ok: boolean;
  errors: string[];
}

export interface NormalizedProviderError {
  code: NormalizedErrorCode;
  retryable: boolean;
  retry_after_ms?: number;
}

export interface ProviderErrorInput {
  kind?: string;
  http_status?: number;
  retry_after_ms?: number;
}

const KIND_TO_CODE: Record<string, NormalizedErrorCode> = {
  auth: "PORT_AUTH_FAILED",
  authentication: "PORT_AUTH_FAILED",
  unauthorized: "PORT_AUTH_FAILED",
  forbidden: "PORT_AUTH_FAILED",
  credential: "PORT_AUTH_FAILED",
  credentials: "PORT_AUTH_FAILED",
  rate_limit: "PORT_RATE_LIMITED",
  rate_limited: "PORT_RATE_LIMITED",
  ratelimited: "PORT_RATE_LIMITED",
  throttled: "PORT_RATE_LIMITED",
  quota: "PORT_RATE_LIMITED",
  timeout: "PORT_TIMEOUT",
  timed_out: "PORT_TIMEOUT",
  deadline_exceeded: "PORT_TIMEOUT",
  unsupported: "PORT_UNSUPPORTED_CAPABILITY",
  unsupported_capability: "PORT_UNSUPPORTED_CAPABILITY",
  not_implemented: "PORT_UNSUPPORTED_CAPABILITY",
  not_supported: "PORT_UNSUPPORTED_CAPABILITY",
  invalid_input: "PORT_INVALID_INPUT",
  bad_request: "PORT_INVALID_INPUT",
  validation: "PORT_INVALID_INPUT",
  provider: "PORT_PROVIDER_ERROR",
  provider_error: "PORT_PROVIDER_ERROR",
  upstream: "PORT_PROVIDER_ERROR",
  server: "PORT_PROVIDER_ERROR",
  unknown: "PORT_PROVIDER_ERROR",
};

const RETRYABLE = new Set<NormalizedErrorCode>([
  "PORT_RATE_LIMITED",
  "PORT_TIMEOUT",
  "PORT_PROVIDER_ERROR",
]);

/** Transport status → normalized code (spec §8 table). */
function statusToCode(status: number): NormalizedErrorCode | null {
  if (status === 401 || status === 403) return "PORT_AUTH_FAILED";
  if (status === 429) return "PORT_RATE_LIMITED";
  if (status === 408 || status === 504) return "PORT_TIMEOUT";
  if (status === 404 || status === 405 || status === 501)
    return "PORT_UNSUPPORTED_CAPABILITY";
  if (status === 400 || status === 409 || status === 422) return "PORT_INVALID_INPUT";
  if (status >= 500 && status <= 599) return "PORT_PROVIDER_ERROR";
  return "PORT_PROVIDER_ERROR";
}

/**
 * Normalize any adapter failure to one of six codes.
 *
 * A recognized adapter classification (`kind`) wins over the transport
 * status: an adapter that knows a 500 was really a rate limit says so.
 * An unrecognized `kind` falls through to the status mapping.
 */
export function normalizeProviderError(
  input?: ProviderErrorInput | null
): NormalizedProviderError {
  const i = input ?? {};
  const kind = typeof i.kind === "string" ? i.kind.toLowerCase().trim() : "";
  let code: NormalizedErrorCode | null = null;

  if (kind && KIND_TO_CODE[kind]) code = KIND_TO_CODE[kind];
  if (!code && Number.isInteger(i.http_status)) code = statusToCode(i.http_status as number);
  if (!code) code = "PORT_PROVIDER_ERROR";

  const out: NormalizedProviderError = { code, retryable: RETRYABLE.has(code) };
  if (
    out.retryable &&
    Number.isInteger(i.retry_after_ms) &&
    (i.retry_after_ms as number) >= 0
  ) {
    out.retry_after_ms = i.retry_after_ms as number;
  }
  return out;
}

/** Return the matched secret kind, or null when the value looks harmless. */
export function secretKind(value: unknown): string | null {
  if (typeof value !== "string") return null;
  for (const [re, name] of SECRET_PATTERNS) if (re.test(value)) return name;
  return null;
}

export function looksLikeSecret(value: unknown): boolean {
  return secretKind(value) !== null;
}

/**
 * Validate a credential reference. Grammar first (it already excludes the
 * character classes real keys use), then the known-secret prefixes.
 */
export function validateCredentialRef(ref: unknown): CheckResult {
  const errors: string[] = [];
  if (typeof ref !== "string") {
    return { ok: false, errors: ["credential_ref must be a string"] };
  }
  if (ref.length > 256) errors.push("credential_ref exceeds 256 characters");
  const kind = secretKind(ref);
  if (kind) {
    errors.push(
      `credential_ref contains secret-like material (${kind}); a reference never carries a secret`
    );
  }
  if (!CRED_REF_RE.test(ref)) {
    errors.push(
      "credential_ref must match cred://<org|agent|user>_<id>/<provider-id>/<slot>[?kid=n|rot=YYYY-MM-DD]"
    );
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Deep scan for secret material. Returns human-readable paths; an empty
 * array means clean. Public keys are fine (`public_key` is not in the key
 * list and a hex ed25519 key is not in the prefix list).
 */
export function findSecretMaterial(value: unknown, path = "$"): string[] {
  const out: string[] = [];
  const walk = (node: unknown, at: string): void => {
    if (typeof node === "string") {
      const kind = secretKind(node);
      if (kind) out.push(`${at}: secret-like value (${kind})`);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((v, idx) => walk(v, `${at}[${idx}]`));
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const child = at === "$" ? `$.${k}` : `${at}.${k}`;
        if (SECRET_KEY_RE.test(k) && typeof v === "string" && v.length > 0) {
          out.push(`${child}: secret-bearing key`);
        } else if (SECRET_CONTEXT_RE.test(k) && typeof v === "string" && v.length > 0) {
          out.push(`${child}: secret-bearing key`);
        }
        walk(v, child);
      }
    }
  };
  walk(value, path);
  return out;
}

const MANIFEST_KEYS = new Set([
  "format",
  "id",
  "display_name",
  "version",
  "port",
  "capabilities",
  "auth",
  "credential_ref_format",
  "limits",
  "unsupported",
  "extensions",
]);

const LIMIT_KEYS = new Set([
  "max_input_bytes",
  "max_output_bytes",
  "timeout_ms",
  "rate_limit_rpm",
  "max_concurrency",
]);

function isPlainObject(v: unknown): v is Record<string, any> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function checkLimits(errors: string[], limits: unknown, at: string): void {
  if (limits === undefined) return;
  if (!isPlainObject(limits)) {
    errors.push(`${at} must be an object`);
    return;
  }
  for (const k of Object.keys(limits)) {
    if (!LIMIT_KEYS.has(k)) errors.push(`${at}.${k} is not a declared limit`);
    else if (!Number.isInteger(limits[k]) || limits[k] < 1)
      errors.push(`${at}.${k} must be a positive integer`);
  }
}

/**
 * Validate a provider-manifest/0.2 document. Structural only: no network,
 * no vendor knowledge, no secret values.
 */
export function validateProviderManifest(manifest: unknown): CheckResult {
  const errors: string[] = [];
  if (!isPlainObject(manifest)) return { ok: false, errors: ["manifest must be an object"] };

  for (const k of Object.keys(manifest)) {
    if (!MANIFEST_KEYS.has(k)) {
      errors.push(`unknown core key '${k}'; provider-specific fields belong in extensions.x-*`);
    }
  }
  if (manifest.format !== "provider-manifest/0.2")
    errors.push("format must be provider-manifest/0.2");
  if (typeof manifest.id !== "string" || !PROVIDER_ID_RE.test(manifest.id))
    errors.push("id must be a lowercase provider id (3-63 chars, [a-z0-9._-])");
  if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version))
    errors.push("version must be a semantic version such as 1.4.0");
  if (typeof manifest.port !== "string" || !PORT_RE.test(manifest.port))
    errors.push("port must be one of the ten ports, or an x- extension port");

  const port = typeof manifest.port === "string" ? manifest.port : "";
  const declared = new Set<string>();
  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) {
    errors.push("capabilities must declare at least one capability");
  } else {
    for (const cap of manifest.capabilities) {
      if (!isPlainObject(cap)) {
        errors.push("each capability must be an object");
        continue;
      }
      const name = cap.name;
      if (typeof name !== "string" || !CAPABILITY_RE.test(name)) {
        errors.push(`capability name '${String(name)}' must match <port>.<verb>[.<noun>]`);
        continue;
      }
      if (declared.has(name)) errors.push(`capability '${name}' is declared twice`);
      declared.add(name);
      if (port && !port.startsWith("x-") && name.split(".")[0] !== port) {
        errors.push(`capability '${name}' does not belong to port '${port}'`);
      }
      if (cap.version !== undefined && !/^[0-9]+(\.[0-9]+)?$/.test(String(cap.version)))
        errors.push(`capability '${name}' version must be like 1 or 1.2`);
      checkLimits(errors, cap.limits, `capabilities.${name}.limits`);
    }
  }

  if (!isPlainObject(manifest.auth)) {
    errors.push("auth must be an object with an interface kind");
  } else {
    const kind = manifest.auth.kind;
    if (!(AUTH_INTERFACE_KINDS as readonly string[]).includes(kind))
      errors.push("auth.kind must be one of the nine declared interface kinds");
    if (typeof manifest.auth.test_capability === "string") {
      if (!CAPABILITY_RE.test(manifest.auth.test_capability))
        errors.push("auth.test_capability must be a capability name");
      else if (!declared.has(manifest.auth.test_capability))
        errors.push("auth.test_capability must be a declared capability");
    }
    if (kind !== "none" && manifest.credential_ref_format === undefined) {
      errors.push("an authenticated provider must declare credential_ref_format");
    }
  }

  if (manifest.credential_ref_format !== undefined) {
    const fmt = manifest.credential_ref_format;
    if (!isPlainObject(fmt)) {
      errors.push("credential_ref_format must be an object");
    } else {
      if (fmt.scheme !== "cred") errors.push("credential_ref_format.scheme must be 'cred'");
      if (fmt.version !== undefined && fmt.version !== 1)
        errors.push("credential_ref_format.version must be 1");
      if (fmt.rotation !== undefined && fmt.rotation !== "optional" && fmt.rotation !== "required")
        errors.push("credential_ref_format.rotation must be optional or required");
      if (fmt.scopes !== undefined) {
        if (!Array.isArray(fmt.scopes)) errors.push("credential_ref_format.scopes must be an array");
        else
          for (const s of fmt.scopes)
            if (s !== "org" && s !== "agent" && s !== "user")
              errors.push("credential_ref_format.scopes may only name org, agent, user");
      }
      if (fmt.slots !== undefined && !Array.isArray(fmt.slots))
        errors.push("credential_ref_format.slots must be an array");
    }
  }

  checkLimits(errors, manifest.limits, "limits");

  if (manifest.unsupported !== undefined) {
    if (!Array.isArray(manifest.unsupported)) {
      errors.push("unsupported must be an array of capability names");
    } else {
      for (const u of manifest.unsupported) {
        if (typeof u !== "string" || !CAPABILITY_RE.test(u)) {
          errors.push(`unsupported entry '${String(u)}' must be a capability name`);
          continue;
        }
        if (declared.has(u))
          errors.push(`capability '${u}' is declared and also listed as unsupported`);
      }
    }
  }

  if (manifest.extensions !== undefined) {
    if (!isPlainObject(manifest.extensions)) {
      errors.push("extensions must be an object");
    } else {
      for (const k of Object.keys(manifest.extensions)) {
        if (!/^x-[a-z0-9]+(-[a-z0-9]+)*$/.test(k))
          errors.push(`extension key '${k}' must be namespaced as x-<vendor>`);
      }
    }
  }

  const secretPaths = findSecretMaterial(manifest);
  for (const p of secretPaths) errors.push(`manifest carries ${p}`);

  return { ok: errors.length === 0, errors };
}

const BINDING_KEYS = new Set(["required", "capabilities", "providers"]);
const ENTRY_KEYS = new Set([
  "id",
  "version",
  "manifest_hash",
  "capability_subset",
  "credential_ref",
  "priority",
  "fallback",
  "enabled",
]);

/**
 * Validate a card's `ports` map. References only: provider id, version,
 * optional manifest hash, capability subset, credential reference and
 * fallback policy. No provider-specific fields, no secrets.
 */
export function validatePorts(ports: unknown): CheckResult {
  const errors: string[] = [];
  if (!isPlainObject(ports)) return { ok: false, errors: ["ports must be an object"] };

  for (const [port, binding] of Object.entries(ports)) {
    if (!PORT_RE.test(port)) {
      errors.push(`port '${port}' is not a declared port (use x-<vendor> for extensions)`);
      continue;
    }
    if (!isPlainObject(binding)) {
      errors.push(`ports.${port} must be an object`);
      continue;
    }
    for (const k of Object.keys(binding)) {
      if (!BINDING_KEYS.has(k)) errors.push(`ports.${port}.${k} is not a binding field`);
    }
    if (binding.required !== undefined && typeof binding.required !== "boolean")
      errors.push(`ports.${port}.required must be a boolean`);
    if (binding.capabilities !== undefined) {
      if (!Array.isArray(binding.capabilities)) {
        errors.push(`ports.${port}.capabilities must be an array`);
      } else {
        for (const c of binding.capabilities) {
          if (typeof c !== "string" || !CAPABILITY_RE.test(c))
            errors.push(`ports.${port}.capabilities entry '${String(c)}' is not a capability name`);
        }
      }
    }
    if (!Array.isArray(binding.providers) || binding.providers.length === 0) {
      errors.push(`ports.${port} needs at least one provider`);
      continue;
    }
    binding.providers.forEach((entry: any, idx: number) => {
      const at = `ports.${port}.providers[${idx}]`;
      if (!isPlainObject(entry)) {
        errors.push(`${at} must be an object`);
        return;
      }
      for (const k of Object.keys(entry)) {
        if (!ENTRY_KEYS.has(k))
          errors.push(`${at}.${k} is provider-specific and must not live in the card`);
      }
      if (typeof entry.id !== "string" || !PROVIDER_ID_RE.test(entry.id))
        errors.push(`${at}.id must be a lowercase provider id`);
      if (typeof entry.version !== "string" || !SEMVER_RE.test(entry.version))
        errors.push(`${at}.version must be a semantic version`);
      const ref = validateCredentialRef(entry.credential_ref);
      for (const e of ref.errors) errors.push(`${at}.${e}`);
      if (entry.manifest_hash !== undefined && !/^[0-9a-f]{64}$/.test(String(entry.manifest_hash)))
        errors.push(`${at}.manifest_hash must be 64 lowercase hex characters`);
      if (entry.capability_subset !== undefined) {
        if (!Array.isArray(entry.capability_subset)) {
          errors.push(`${at}.capability_subset must be an array`);
        } else {
          for (const c of entry.capability_subset) {
            if (typeof c !== "string" || !CAPABILITY_RE.test(c))
              errors.push(`${at}.capability_subset entry '${String(c)}' is not a capability name`);
          }
        }
      }
      if (entry.priority !== undefined) {
        if (!Number.isInteger(entry.priority) || entry.priority < 1 || entry.priority > 99)
          errors.push(`${at}.priority must be an integer 1-99`);
      }
      for (const b of ["fallback", "enabled"] as const) {
        if (entry[b] !== undefined && typeof entry[b] !== "boolean")
          errors.push(`${at}.${b} must be a boolean`);
      }
    });
  }

  const secretPaths = findSecretMaterial(ports);
  for (const p of secretPaths) errors.push(`ports carries ${p}`);

  return { ok: errors.length === 0, errors };
}

/**
 * Selection-time outcome reasons. Not error codes: they explain why an
 * adapter was skipped while another was still being considered.
 */
export interface SelectionReason {
  provider_id: string;
  code: NormalizedErrorCode;
  detail: string;
}

export interface SelectionResult {
  ok: boolean;
  provider?: any;
  manifest?: any;
  error?: NormalizedProviderError & { message: string };
  reasons: SelectionReason[];
}

/** Canonical SHA-256 of a whole manifest document (content address). */
export function manifestHash(manifest: unknown): string {
  return createHash("sha256").update(canonicalJson(manifest), "utf8").digest("hex");
}

/**
 * Manifest fields that change behaviour. A rebuild that only changes vendor
 * `extensions` (or the display name) keeps the same contract hash, so a
 * pinned card binding survives an implementation swap without a card edit.
 */
export const MANIFEST_CONTRACT_KEYS = [
  "format",
  "id",
  "version",
  "port",
  "capabilities",
  "auth",
  "credential_ref_format",
  "limits",
  "unsupported",
] as const;

/** SHA-256 of the contract projection of a manifest: what a pin means. */
export function manifestContractHash(manifest: any): string {
  const body: Record<string, unknown> = {};
  for (const k of MANIFEST_CONTRACT_KEYS) {
    if (manifest && manifest[k] !== undefined) body[k] = manifest[k];
  }
  return createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
}

function byPriority(entries: any[]): any[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const pa = Number.isInteger(a.e?.priority) ? a.e.priority : 1;
      const pb = Number.isInteger(b.e?.priority) ? b.e.priority : 1;
      return pa === pb ? a.i - b.i : pa - pb;
    })
    .map((x) => x.e);
}

function covers(manifest: any, subset: unknown, required: string[]): boolean {
  const declared = new Set<string>();
  for (const cap of manifest?.capabilities ?? []) {
    if (cap && typeof cap.name === "string") declared.add(cap.name);
  }
  const allowed = Array.isArray(subset) ? new Set(subset.map(String)) : null;
  for (const need of required) {
    if (!declared.has(need)) return false;
    if (allowed && !allowed.has(need)) return false;
  }
  return true;
}

/**
 * Choose the adapter that serves one port for a required capability set.
 *
 * This is the replacement gate: a card names a port and what it needs; the
 * platform picks an adapter that provably covers it. Nothing here mutates
 * the card, which is why swapping an implementation with the same manifest
 * contract leaves the card hash, acting_hash and ports appendix untouched.
 *
 * Refusal is explicit. If no enabled adapter covers the requirement the
 * caller gets PORT_UNSUPPORTED_CAPABILITY; there is no silent degradation
 * and no partial binding.
 */
export function selectProvider(
  port: string,
  requiredCapabilities: string[],
  entries: any[],
  manifests: Record<string, any>
): SelectionResult {
  const reasons: SelectionReason[] = [];
  const required = Array.isArray(requiredCapabilities) ? requiredCapabilities.map(String) : [];

  if (typeof port !== "string" || !PORT_RE.test(port)) {
    return {
      ok: false,
      reasons,
      error: {
        code: "PORT_INVALID_INPUT",
        retryable: false,
        message: `invalid port '${String(port)}'`,
      },
    };
  }
  for (const need of required) {
    if (!CAPABILITY_RE.test(need)) {
      return {
        ok: false,
        reasons,
        error: {
          code: "PORT_INVALID_INPUT",
          retryable: false,
          message: `invalid required capability '${need}'`,
        },
      };
    }
    if (!port.startsWith("x-") && need.split(".")[0] !== port) {
      return {
        ok: false,
        reasons,
        error: {
          code: "PORT_INVALID_INPUT",
          retryable: false,
          message: `required capability '${need}' does not belong to port '${port}'`,
        },
      };
    }
  }

  const candidates = byPriority(Array.isArray(entries) ? entries : []).filter(
    (e) => e && e.enabled !== false
  );

  for (const entry of candidates) {
    const id = String(entry.id ?? "");
    const manifest = manifests?.[id];
    if (!manifest) {
      reasons.push({ provider_id: id, code: "PORT_PROVIDER_ERROR", detail: "manifest not available" });
      continue;
    }
    if (
      typeof entry.manifest_hash === "string" &&
      entry.manifest_hash !== manifestContractHash(manifest)
    ) {
      reasons.push({
        provider_id: id,
        code: "PORT_PROVIDER_ERROR",
        detail: "manifest contract does not match the pinned hash",
      });
      continue;
    }
    if (!covers(manifest, entry.capability_subset, required)) {
      reasons.push({
        provider_id: id,
        code: "PORT_UNSUPPORTED_CAPABILITY",
        detail: `manifest does not cover ${required.join(", ") || "(no requirement)"}`,
      });
      continue;
    }
    const provider = { ...entry };
    return { ok: true, provider, manifest, reasons };
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reasons,
      error: { code: "PORT_PROVIDER_ERROR", retryable: false, message: "no enabled provider for port" },
    };
  }
  const allUnsupported = reasons.every((r) => r.code === "PORT_UNSUPPORTED_CAPABILITY");
  if (allUnsupported && reasons.length === candidates.length) {
    return {
      ok: false,
      reasons,
      error: {
        code: "PORT_UNSUPPORTED_CAPABILITY",
        retryable: false,
        message: `no provider covers ${required.join(", ")}`,
      },
    };
  }
  return {
    ok: false,
    reasons,
    error: {
      code: "PORT_PROVIDER_ERROR",
      retryable: false,
      message: "no usable provider (see reasons)",
    },
  };
}
/* ------------------------------------------------------------------------- *
 * Credential rotation (provider-ports-0.2 §7.1)
 *
 * A reference may pin a key id (`kid`) and may carry a rotation hint (`rot`).
 * Neither is a secret. Resolution is a pre-flight decision made against the
 * vault's slot state, never against the vendor: the adapter only ever receives
 * a resolved handle from the vault. Refusals are named here so a caller can
 * tell "unknown key" from "retired key" without reading a vendor message, and
 * each maps onto one of the six normalized provider codes, so the taxonomy
 * stays six codes wide.
 * ------------------------------------------------------------------------- */

export type RotationRefusalCode =
  | "ROTATION_MALFORMED"
  | "ROTATION_UNKNOWN_KID"
  | "ROTATION_RETIRED_KID"
  | "ROTATION_OVERLAP"
  | "ROTATION_NO_ACTIVE_KEY";

/** A rotation refusal still reports a normalized provider code. */
export const ROTATION_PORT_CODE: Record<RotationRefusalCode, NormalizedErrorCode> = {
  ROTATION_MALFORMED: "PORT_INVALID_INPUT",
  ROTATION_UNKNOWN_KID: "PORT_AUTH_FAILED",
  ROTATION_RETIRED_KID: "PORT_AUTH_FAILED",
  ROTATION_OVERLAP: "PORT_AUTH_FAILED",
  ROTATION_NO_ACTIVE_KEY: "PORT_AUTH_FAILED",
};

export interface CredentialRefParts {
  scope: string;
  provider_id: string;
  slot: string;
  kid?: number;
  rot?: string;
}

export type VaultKeyState = "active" | "grace" | "retired";

export interface VaultKey {
  kid: number;
  state: VaultKeyState;
  grace_until?: string;
}

export interface VaultSlot {
  keys: VaultKey[];
}

export interface RotationResult {
  ok: boolean;
  kid?: number;
  pinned?: boolean;
  grace?: boolean;
  rot?: string | null;
  code?: RotationRefusalCode;
  port_code?: NormalizedErrorCode;
  retryable?: boolean;
  detail?: string;
}

const ISO_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const KID_STATE = new Set(["active", "grace", "retired"]);

function rotationRefusal(code: RotationRefusalCode, detail: string): RotationResult {
  return {
    ok: false,
    code,
    port_code: ROTATION_PORT_CODE[code],
    retryable: false,
    detail,
  };
}

/** Split a grammar-valid reference. Returns null instead of repairing it. */
export function parseCredentialRef(ref: unknown): CredentialRefParts | null {
  if (typeof ref !== "string" || !CRED_REF_RE.test(ref)) return null;
  const body = ref.slice("cred://".length);
  const q = body.indexOf("?");
  const pathPart = q < 0 ? body : body.slice(0, q);
  const query = q < 0 ? "" : body.slice(q + 1);
  const [scope, provider_id, slot] = pathPart.split("/");
  const parts: CredentialRefParts = { scope, provider_id, slot };
  if (query) {
    for (const pair of query.split("&")) {
      const [key, value] = pair.split("=");
      if (key === "kid") parts.kid = Number(value);
      else if (key === "rot") parts.rot = value;
    }
  }
  return parts;
}

/**
 * Resolve a reference against one vault slot. `now` is an ISO date; a grace
 * window is open through the end of its `grace_until` date (inclusive), so the
 * answer does not depend on a clock timezone.
 *
 * Only `kid` selects a key. `rot` is an owner hint the vault reads; it never
 * selects a kid and never proves that a rotation happened.
 */
export function resolveCredentialRotation(
  ref: unknown,
  slot: VaultSlot | unknown,
  now: string
): RotationResult {
  const parts = parseCredentialRef(ref);
  if (!parts) {
    return rotationRefusal(
      "ROTATION_MALFORMED",
      "credential reference is malformed; a rotation marker must be ?kid=<int> or ?rot=<YYYY-MM-DD>"
    );
  }
  if (typeof now !== "string" || !ISO_DATE_RE.test(now)) {
    return rotationRefusal("ROTATION_MALFORMED", "now must be an ISO date (YYYY-MM-DD)");
  }
  if (!slot || typeof slot !== "object" || !Array.isArray((slot as VaultSlot).keys)) {
    return rotationRefusal("ROTATION_MALFORMED", "vault slot state must be an object with a keys array");
  }
  const keys = (slot as VaultSlot).keys;
  if (keys.length === 0) {
    return rotationRefusal("ROTATION_NO_ACTIVE_KEY", "vault slot has no keys");
  }
  const seen = new Set<number>();
  let active = 0;
  let graceKeys = 0;
  for (const key of keys) {
    if (!key || typeof key !== "object" || !Number.isInteger(key.kid) || key.kid < 0) {
      return rotationRefusal("ROTATION_MALFORMED", "vault slot contains a key without a non-negative integer kid");
    }
    if (!KID_STATE.has(key.state)) {
      return rotationRefusal("ROTATION_MALFORMED", `vault kid ${key.kid} has an unknown state`);
    }
    if (seen.has(key.kid)) {
      return rotationRefusal("ROTATION_OVERLAP", `vault kid ${key.kid} is listed twice`);
    }
    seen.add(key.kid);
    if (key.state === "active") active += 1;
    if (key.state === "grace") {
      graceKeys += 1;
      if (typeof key.grace_until !== "string" || !ISO_DATE_RE.test(key.grace_until)) {
        return rotationRefusal("ROTATION_MALFORMED", `vault kid ${key.kid} is in grace without an ISO grace_until`);
      }
    }
  }
  if (active > 1) return rotationRefusal("ROTATION_OVERLAP", "vault slot has more than one active kid");
  if (graceKeys > 1) return rotationRefusal("ROTATION_OVERLAP", "vault slot has more than one kid in grace");
  if (active === 0) return rotationRefusal("ROTATION_NO_ACTIVE_KEY", "vault slot has no active kid");

  const activeKey = keys.find((k) => k.state === "active")!;
  const selected = parts.kid === undefined ? activeKey : keys.find((k) => k.kid === parts.kid);
  if (!selected) {
    return rotationRefusal("ROTATION_UNKNOWN_KID", `kid ${parts.kid} is not present in the vault slot`);
  }
  if (selected.state === "retired") {
    return rotationRefusal("ROTATION_RETIRED_KID", `kid ${selected.kid} is retired; rotate the reference to the active kid`);
  }
  if (selected.state === "grace" && now > String(selected.grace_until)) {
    return rotationRefusal(
      "ROTATION_RETIRED_KID",
      `kid ${selected.kid} is past its grace_until ${selected.grace_until}; rotation is complete`
    );
  }
  return {
    ok: true,
    kid: selected.kid,
    pinned: parts.kid !== undefined,
    grace: selected.state === "grace",
    rot: parts.rot ?? null,
  };
}

/**
 * Check one card binding against the manifest's rotation declaration.
 * `rotation: "required"` means the binding must pin a `kid`; `optional`
 * permits a kid-less reference, which resolves to the vault's active kid and
 * therefore survives a vault rotation with no card edit.
 */
export function validateRotationBinding(ref: unknown, manifest: unknown): CheckResult {
  const base = validateCredentialRef(ref);
  const errors = [...base.errors];
  if (!isPlainObject(manifest)) {
    errors.push("manifest must be an object");
    return { ok: false, errors };
  }
  const fmt = (manifest as any).credential_ref_format;
  const rotation = isPlainObject(fmt) ? (fmt as any).rotation : undefined;
  if (rotation === "required") {
    const parts = parseCredentialRef(ref);
    if (parts && parts.kid === undefined) {
      errors.push("credential_ref_format.rotation is required: the binding must pin a kid");
    }
  }
  return { ok: errors.length === 0, errors };
}
