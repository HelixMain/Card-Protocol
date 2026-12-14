"""provider_ports — business-card/0.2 provider port surface (Python mirror).

Mirror of implementations/typescript/src/provider-ports.ts. Both sides run
conformance/providers/cases.json; conformance/check_provider_parity.py
compares their results field by field, so this file is only correct when it
agrees with the TypeScript side byte for byte (including messages).

Spec: spec/provider-ports-0.2.md (§3 ports, §4 manifest, §5 capabilities,
§6 auth kinds, §7 credential references, §8 error taxonomy).

Two rules drive everything here:
  1. The card core never names a provider's field. Adapters declare; the
     card references. Provider-specific configuration stays in the
     manifest's namespaced ``extensions`` bag.
  2. A credential reference is a pointer, not a value. Anything that looks
     like a literal key is rejected, never repaired.
"""
from __future__ import annotations

import re

PROVIDER_PORTS = (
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
)

AUTH_INTERFACE_KINDS = (
    "none",
    "api_key",
    "bearer_token",
    "oauth2_client_credentials",
    "oauth2_authorization_code",
    "signed_request",
    "mtls",
    "device_pairing",
    "session_cookie",
)

NORMALIZED_ERROR_CODES = (
    "PORT_AUTH_FAILED",
    "PORT_RATE_LIMITED",
    "PORT_TIMEOUT",
    "PORT_UNSUPPORTED_CAPABILITY",
    "PORT_INVALID_INPUT",
    "PORT_PROVIDER_ERROR",
)

# Capability names are port-scoped: <port>.<verb>[.<noun>].
_CAPABILITY_RE = re.compile(
    r"^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?\Z"
)
_PROVIDER_ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]\Z")
_SEMVER_RE = re.compile(
    r"^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?\Z"
)
_PORT_RE = re.compile(
    r"^(telephony|mesh|realtime_media|avatar_dna|avatar_render|speech|model|"
    r"memory|identity|web|x-[a-z0-9]+(-[a-z0-9]+)*)\Z"
)
_CRED_REF_RE = re.compile(
    r"^cred://(org|agent|user)_[A-Za-z0-9][A-Za-z0-9_-]{2,63}/"
    r"[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]/[a-z][a-z0-9_-]{1,31}"
    r"(\?(kid=[0-9]{1,9}(&rot=[0-9]{4}-[0-9]{2}-[0-9]{2})?"
    r"|rot=[0-9]{4}-[0-9]{2}-[0-9]{2}(&kid=[0-9]{1,9})?))?\Z"
)
_CAPABILITY_VERSION_RE = re.compile(r"^[0-9]+(\.[0-9]+)?\Z")
_SEMVER_CAP_RE = re.compile(r"^[0-9]+(\.[0-9]+)?\Z")

# Known secret prefixes and shapes. Deliberately small and specific: this is
# the "reject obvious literal keys" gate, not an entropy oracle.
SECRET_PATTERNS = (
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "pem-private-key"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{16,}"), "sk-prefixed-key"),
    (re.compile(r"\bsk_(live|test)_[A-Za-z0-9]{8,}"), "stripe-secret-key"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "aws-access-key-id"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"), "github-token"),
    (re.compile(r"\bxox[abposr]-[A-Za-z0-9-]{8,}"), "slack-token"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"), "google-api-key"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\."), "jwt"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._-]{10,}"), "bearer-token"),
    (re.compile(r"\b[bB]asic\s+[A-Za-z0-9+/=]{12,}"), "basic-auth-blob"),
    (re.compile(r"\bAccountKey=[A-Za-z0-9+/=]{20,}"), "azure-account-key"),
)

_SECRET_KEY_RE = re.compile(
    r"^(api_?key|secret|client_secret|token|access_token|refresh_token|password"
    r"|passwd|private_key|secret_key|access_key|session_key|credentials?)\Z",
    re.IGNORECASE,
)
_SECRET_CONTEXT_RE = re.compile(
    r"(?:^|[._-])secret(?:[._-]|$)|(?:^|[._-])private_key(?:$|[._-])",
    re.IGNORECASE,
)

_KIND_TO_CODE = {
    "auth": "PORT_AUTH_FAILED",
    "authentication": "PORT_AUTH_FAILED",
    "unauthorized": "PORT_AUTH_FAILED",
    "forbidden": "PORT_AUTH_FAILED",
    "credential": "PORT_AUTH_FAILED",
    "credentials": "PORT_AUTH_FAILED",
    "rate_limit": "PORT_RATE_LIMITED",
    "rate_limited": "PORT_RATE_LIMITED",
    "ratelimited": "PORT_RATE_LIMITED",
    "throttled": "PORT_RATE_LIMITED",
    "quota": "PORT_RATE_LIMITED",
    "timeout": "PORT_TIMEOUT",
    "timed_out": "PORT_TIMEOUT",
    "deadline_exceeded": "PORT_TIMEOUT",
    "unsupported": "PORT_UNSUPPORTED_CAPABILITY",
    "unsupported_capability": "PORT_UNSUPPORTED_CAPABILITY",
    "not_implemented": "PORT_UNSUPPORTED_CAPABILITY",
    "not_supported": "PORT_UNSUPPORTED_CAPABILITY",
    "invalid_input": "PORT_INVALID_INPUT",
    "bad_request": "PORT_INVALID_INPUT",
    "validation": "PORT_INVALID_INPUT",
    "provider": "PORT_PROVIDER_ERROR",
    "provider_error": "PORT_PROVIDER_ERROR",
    "upstream": "PORT_PROVIDER_ERROR",
    "server": "PORT_PROVIDER_ERROR",
    "unknown": "PORT_PROVIDER_ERROR",
}

_RETRYABLE = frozenset(
    ("PORT_RATE_LIMITED", "PORT_TIMEOUT", "PORT_PROVIDER_ERROR")
)


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_obj(value) -> bool:
    return isinstance(value, dict)


def status_to_code(status: int):
    """Transport status -> normalized code (spec section 8 table)."""
    if status in (401, 403):
        return "PORT_AUTH_FAILED"
    if status == 429:
        return "PORT_RATE_LIMITED"
    if status in (408, 504):
        return "PORT_TIMEOUT"
    if status in (404, 405, 501):
        return "PORT_UNSUPPORTED_CAPABILITY"
    if status in (400, 409, 422):
        return "PORT_INVALID_INPUT"
    if 500 <= status <= 599:
        return "PORT_PROVIDER_ERROR"
    return "PORT_PROVIDER_ERROR"


def normalize_provider_error(payload=None):
    """Normalize any adapter failure to one of six codes.

    A recognized adapter classification (``kind``) wins over the transport
    status: an adapter that knows a 500 was really a rate limit says so.
    An unrecognized ``kind`` falls through to the status mapping.
    """
    i = payload if isinstance(payload, dict) else {}
    kind = i.get("kind")
    kind = kind.lower().strip() if isinstance(kind, str) else ""
    code = None
    if kind and kind in _KIND_TO_CODE:
        code = _KIND_TO_CODE[kind]
    if code is None and _is_int(i.get("http_status")):
        code = status_to_code(i["http_status"])
    if code is None:
        code = "PORT_PROVIDER_ERROR"

    out = {"code": code, "retryable": code in _RETRYABLE}
    if out["retryable"] and _is_int(i.get("retry_after_ms")) and i["retry_after_ms"] >= 0:
        out["retry_after_ms"] = i["retry_after_ms"]
    return out


def secret_kind(value):
    """Return the matched secret kind, or None when the value looks harmless."""
    if not isinstance(value, str):
        return None
    for pattern, name in SECRET_PATTERNS:
        if pattern.search(value):
            return name
    return None


def looks_like_secret(value) -> bool:
    return secret_kind(value) is not None


def validate_credential_ref(ref):
    """Validate a credential reference (shape -> errors, message order fixed)."""
    errors = []
    if not isinstance(ref, str):
        return {"ok": False, "errors": ["credential_ref must be a string"]}
    if len(ref) > 256:
        errors.append("credential_ref exceeds 256 characters")
    kind = secret_kind(ref)
    if kind:
        errors.append(
            f"credential_ref contains secret-like material ({kind}); "
            "a reference never carries a secret"
        )
    if not _CRED_REF_RE.match(ref):
        errors.append(
            "credential_ref must match "
            "cred://<org|agent|user>_<id>/<provider-id>/<slot>[?kid=n|rot=YYYY-MM-DD]"
        )
    return {"ok": not errors, "errors": errors}


def find_secret_material(value, path="$"):
    """Deep scan for secret material; returns paths, empty means clean."""
    out = []

    def walk(node, at):
        if isinstance(node, str):
            kind = secret_kind(node)
            if kind:
                out.append(f"{at}: secret-like value ({kind})")
            return
        if isinstance(node, list):
            for idx, item in enumerate(node):
                walk(item, f"{at}[{idx}]")
            return
        if isinstance(node, dict):
            for key, child_value in node.items():
                child = f"$.{key}" if at == "$" else f"{at}.{key}"
                if (
                    _SECRET_KEY_RE.match(key)
                    and isinstance(child_value, str)
                    and len(child_value) > 0
                ):
                    out.append(f"{child}: secret-bearing key")
                elif (
                    _SECRET_CONTEXT_RE.search(key)
                    and isinstance(child_value, str)
                    and len(child_value) > 0
                ):
                    out.append(f"{child}: secret-bearing key")
                walk(child_value, child)

    walk(value, path)
    return out


_MANIFEST_KEYS = frozenset(
    (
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
    )
)
_LIMIT_KEYS = frozenset(
    ("max_input_bytes", "max_output_bytes", "timeout_ms", "rate_limit_rpm", "max_concurrency")
)


def _check_limits(errors, limits, at):
    if limits is None:
        return
    if not _is_obj(limits):
        errors.append(f"{at} must be an object")
        return
    for key, val in limits.items():
        if key not in _LIMIT_KEYS:
            errors.append(f"{at}.{key} is not a declared limit")
        elif not _is_int(val) or val < 1:
            errors.append(f"{at}.{key} must be a positive integer")


def validate_provider_manifest(manifest):
    """Validate a provider-manifest/0.2 document (structural only)."""
    errors = []
    if not _is_obj(manifest):
        return {"ok": False, "errors": ["manifest must be an object"]}

    for key in manifest.keys():
        if key not in _MANIFEST_KEYS:
            errors.append(
                f"unknown core key '{key}'; provider-specific fields belong in extensions.x-*"
            )
    if manifest.get("format") != "provider-manifest/0.2":
        errors.append("format must be provider-manifest/0.2")
    if not isinstance(manifest.get("id"), str) or not _PROVIDER_ID_RE.match(manifest["id"]):
        errors.append("id must be a lowercase provider id (3-63 chars, [a-z0-9._-])")
    if not isinstance(manifest.get("version"), str) or not _SEMVER_RE.match(manifest["version"]):
        errors.append("version must be a semantic version such as 1.4.0")
    if not isinstance(manifest.get("port"), str) or not _PORT_RE.match(manifest["port"]):
        errors.append("port must be one of the ten ports, or an x- extension port")

    port = manifest["port"] if isinstance(manifest.get("port"), str) else ""
    declared = set()
    caps = manifest.get("capabilities")
    if not isinstance(caps, list) or len(caps) == 0:
        errors.append("capabilities must declare at least one capability")
    else:
        for cap in caps:
            if not _is_obj(cap):
                errors.append("each capability must be an object")
                continue
            name = cap.get("name")
            if not isinstance(name, str) or not _CAPABILITY_RE.match(name):
                errors.append(
                    f"capability name '{name}' must match <port>.<verb>[.<noun>]"
                )
                continue
            if name in declared:
                errors.append(f"capability '{name}' is declared twice")
            declared.add(name)
            if port and not port.startswith("x-") and name.split(".")[0] != port:
                errors.append(f"capability '{name}' does not belong to port '{port}'")
            if "version" in cap and not _CAPABILITY_VERSION_RE.match(str(cap["version"])):
                errors.append(f"capability '{name}' version must be like 1 or 1.2")
            _check_limits(errors, cap.get("limits"), f"capabilities.{name}.limits")

    auth = manifest.get("auth")
    if not _is_obj(auth):
        errors.append("auth must be an object with an interface kind")
    else:
        kind = auth.get("kind")
        if kind not in AUTH_INTERFACE_KINDS:
            errors.append("auth.kind must be one of the nine declared interface kinds")
        if isinstance(auth.get("test_capability"), str):
            if not _CAPABILITY_RE.match(auth["test_capability"]):
                errors.append("auth.test_capability must be a capability name")
            elif auth["test_capability"] not in declared:
                errors.append("auth.test_capability must be a declared capability")
        if kind != "none" and "credential_ref_format" not in manifest:
            errors.append("an authenticated provider must declare credential_ref_format")

    if "credential_ref_format" in manifest:
        fmt = manifest["credential_ref_format"]
        if not _is_obj(fmt):
            errors.append("credential_ref_format must be an object")
        else:
            if fmt.get("scheme") != "cred":
                errors.append("credential_ref_format.scheme must be 'cred'")
            if "version" in fmt and fmt["version"] != 1:
                errors.append("credential_ref_format.version must be 1")
            if "rotation" in fmt and fmt["rotation"] not in ("optional", "required"):
                errors.append("credential_ref_format.rotation must be optional or required")
            if "scopes" in fmt:
                if not isinstance(fmt["scopes"], list):
                    errors.append("credential_ref_format.scopes must be an array")
                else:
                    for scope in fmt["scopes"]:
                        if scope not in ("org", "agent", "user"):
                            errors.append(
                                "credential_ref_format.scopes may only name org, agent, user"
                            )
            if "slots" in fmt and not isinstance(fmt["slots"], list):
                errors.append("credential_ref_format.slots must be an array")

    _check_limits(errors, manifest.get("limits"), "limits")

    if "unsupported" in manifest:
        unsupported = manifest["unsupported"]
        if not isinstance(unsupported, list):
            errors.append("unsupported must be an array of capability names")
        else:
            for item in unsupported:
                if not isinstance(item, str) or not _CAPABILITY_RE.match(item):
                    errors.append(
                        f"unsupported entry '{item}' must be a capability name"
                    )
                    continue
                if item in declared:
                    errors.append(
                        f"capability '{item}' is declared and also listed as unsupported"
                    )

    if "extensions" in manifest:
        extensions = manifest["extensions"]
        if not _is_obj(extensions):
            errors.append("extensions must be an object")
        else:
            for key in extensions.keys():
                if not re.match(r"^x-[a-z0-9]+(-[a-z0-9]+)*\Z", key):
                    errors.append(f"extension key '{key}' must be namespaced as x-<vendor>")

    for path in find_secret_material(manifest):
        errors.append(f"manifest carries {path}")

    return {"ok": not errors, "errors": errors}


_BINDING_KEYS = frozenset(("required", "capabilities", "providers"))
_ENTRY_KEYS = frozenset(
    (
        "id",
        "version",
        "manifest_hash",
        "capability_subset",
        "credential_ref",
        "priority",
        "fallback",
        "enabled",
    )
)


def validate_ports(ports):
    """Validate a card's ``ports`` map: references only, no secrets."""
    errors = []
    if not _is_obj(ports):
        return {"ok": False, "errors": ["ports must be an object"]}

    for port, binding in ports.items():
        if not _PORT_RE.match(port):
            errors.append(
                f"port '{port}' is not a declared port (use x-<vendor> for extensions)"
            )
            continue
        if not _is_obj(binding):
            errors.append(f"ports.{port} must be an object")
            continue
        for key in binding.keys():
            if key not in _BINDING_KEYS:
                errors.append(f"ports.{port}.{key} is not a binding field")
        if "required" in binding and not isinstance(binding["required"], bool):
            errors.append(f"ports.{port}.required must be a boolean")
        if "capabilities" in binding:
            caps = binding["capabilities"]
            if not isinstance(caps, list):
                errors.append(f"ports.{port}.capabilities must be an array")
            else:
                for cap in caps:
                    if not isinstance(cap, str) or not _CAPABILITY_RE.match(cap):
                        errors.append(
                            f"ports.{port}.capabilities entry '{cap}' is not a capability name"
                        )
        providers = binding.get("providers")
        if not isinstance(providers, list) or len(providers) == 0:
            errors.append(f"ports.{port} needs at least one provider")
            continue
        for idx, entry in enumerate(providers):
            at = f"ports.{port}.providers[{idx}]"
            if not _is_obj(entry):
                errors.append(f"{at} must be an object")
                continue
            for key in entry.keys():
                if key not in _ENTRY_KEYS:
                    errors.append(
                        f"{at}.{key} is provider-specific and must not live in the card"
                    )
            if not isinstance(entry.get("id"), str) or not _PROVIDER_ID_RE.match(entry["id"]):
                errors.append(f"{at}.id must be a lowercase provider id")
            if not isinstance(entry.get("version"), str) or not _SEMVER_RE.match(
                entry["version"]
            ):
                errors.append(f"{at}.version must be a semantic version")
            ref = validate_credential_ref(entry.get("credential_ref"))
            for msg in ref["errors"]:
                errors.append(f"{at}.{msg}")
            if "manifest_hash" in entry and not re.match(
                r"^[0-9a-f]{64}\Z", str(entry["manifest_hash"])
            ):
                errors.append(f"{at}.manifest_hash must be 64 lowercase hex characters")
            if "capability_subset" in entry:
                subset = entry["capability_subset"]
                if not isinstance(subset, list):
                    errors.append(f"{at}.capability_subset must be an array")
                else:
                    for cap in subset:
                        if not isinstance(cap, str) or not _CAPABILITY_RE.match(cap):
                            errors.append(
                                f"{at}.capability_subset entry '{cap}' is not a capability name"
                            )
            if "priority" in entry:
                priority = entry["priority"]
                if not _is_int(priority) or priority < 1 or priority > 99:
                    errors.append(f"{at}.priority must be an integer 1-99")
            for flag in ("fallback", "enabled"):
                if flag in entry and not isinstance(entry[flag], bool):
                    errors.append(f"{at}.{flag} must be a boolean")

    for path in find_secret_material(ports):
        errors.append(f"ports carries {path}")

    return {"ok": not errors, "errors": errors}


MANIFEST_CONTRACT_KEYS = (
    "format",
    "id",
    "version",
    "port",
    "capabilities",
    "auth",
    "credential_ref_format",
    "limits",
    "unsupported",
)


def manifest_hash(manifest):
    """Canonical SHA-256 of a whole manifest document (content address)."""
    import hashlib

    from canonical import canonical_bytes

    return hashlib.sha256(canonical_bytes(manifest).encode()).hexdigest()


def manifest_contract_hash(manifest):
    """SHA-256 of the contract projection of a manifest: what a pin means.

    A rebuild that only changes vendor ``extensions`` (or the display name)
    keeps the same contract hash, so a pinned card binding survives an
    implementation swap without a card edit.
    """
    import hashlib

    from canonical import canonical_bytes

    body = {}
    if isinstance(manifest, dict):
        for key in MANIFEST_CONTRACT_KEYS:
            if key in manifest:
                body[key] = manifest[key]
    return hashlib.sha256(canonical_bytes(body).encode()).hexdigest()


def _by_priority(entries):
    indexed = list(enumerate(entries or []))
    indexed.sort(
        key=lambda pair: (
            pair[1].get("priority") if _is_int(pair[1].get("priority")) else 1,
            pair[0],
        )
    )
    return [entry for _, entry in indexed]


def _covers(manifest, subset, required):
    declared = set()
    for cap in (manifest or {}).get("capabilities") or []:
        if isinstance(cap, dict) and isinstance(cap.get("name"), str):
            declared.add(cap["name"])
    allowed = set(str(x) for x in subset) if isinstance(subset, list) else None
    for need in required:
        if need not in declared:
            return False
        if allowed is not None and need not in allowed:
            return False
    return True


def select_provider(port, required_capabilities, entries, manifests):
    """Choose the adapter that serves one port for a required capability set.

    Mirror of the TypeScript ``selectProvider``. The replacement gate: a card
    names a port and what it needs; the platform picks an adapter that
    provably covers it. Nothing here mutates the card, so swapping an
    implementation with the same manifest contract leaves the card hash,
    acting_hash and ports appendix untouched.

    Refusal is explicit: if no enabled adapter covers the requirement the
    caller gets PORT_UNSUPPORTED_CAPABILITY, never a silent degradation.
    """
    reasons = []
    required = [str(x) for x in required_capabilities] if isinstance(required_capabilities, list) else []

    if not isinstance(port, str) or not _PORT_RE.match(port):
        return {
            "ok": False,
            "reasons": reasons,
            "error": {
                "code": "PORT_INVALID_INPUT",
                "retryable": False,
                "message": f"invalid port '{port}'",
            },
        }
    for need in required:
        if not _CAPABILITY_RE.match(need):
            return {
                "ok": False,
                "reasons": reasons,
                "error": {
                    "code": "PORT_INVALID_INPUT",
                    "retryable": False,
                    "message": f"invalid required capability '{need}'",
                },
            }
        if not port.startswith("x-") and need.split(".")[0] != port:
            return {
                "ok": False,
                "reasons": reasons,
                "error": {
                    "code": "PORT_INVALID_INPUT",
                    "retryable": False,
                    "message": f"required capability '{need}' does not belong to port '{port}'",
                },
            }

    candidates = [
        entry
        for entry in _by_priority(entries if isinstance(entries, list) else [])
        if entry and entry.get("enabled") is not False
    ]

    for entry in candidates:
        provider_id = str(entry.get("id", ""))
        manifest = (manifests or {}).get(provider_id)
        if not manifest:
            reasons.append(
                {
                    "provider_id": provider_id,
                    "code": "PORT_PROVIDER_ERROR",
                    "detail": "manifest not available",
                }
            )
            continue
        pin = entry.get("manifest_hash")
        if isinstance(pin, str) and pin != manifest_contract_hash(manifest):
            reasons.append(
                {
                    "provider_id": provider_id,
                    "code": "PORT_PROVIDER_ERROR",
                    "detail": "manifest contract does not match the pinned hash",
                }
            )
            continue
        if not _covers(manifest, entry.get("capability_subset"), required):
            joined = ", ".join(required) if required else "(no requirement)"
            reasons.append(
                {
                    "provider_id": provider_id,
                    "code": "PORT_UNSUPPORTED_CAPABILITY",
                    "detail": f"manifest does not cover {joined}",
                }
            )
            continue
        return {"ok": True, "provider": dict(entry), "manifest": manifest, "reasons": reasons}

    if len(candidates) == 0:
        return {
            "ok": False,
            "reasons": reasons,
            "error": {
                "code": "PORT_PROVIDER_ERROR",
                "retryable": False,
                "message": "no enabled provider for port",
            },
        }
    all_unsupported = all(r["code"] == "PORT_UNSUPPORTED_CAPABILITY" for r in reasons)
    if all_unsupported and len(reasons) == len(candidates):
        return {
            "ok": False,
            "reasons": reasons,
            "error": {
                "code": "PORT_UNSUPPORTED_CAPABILITY",
                "retryable": False,
                "message": f"no provider covers {', '.join(required)}",
            },
        }
    return {
        "ok": False,
        "reasons": reasons,
        "error": {
            "code": "PORT_PROVIDER_ERROR",
            "retryable": False,
            "message": "no usable provider (see reasons)",
        },
    }


# --- Credential rotation (provider-ports-0.2 section 7.1) -------------------
# Mirrors implementations/typescript/src/provider-ports.ts. A `kid` pins a key
# id inside a vault slot; a `rot` date is an owner hint, never a selector. A
# refusal is named and still maps onto one of the six provider codes.

ROTATION_REFUSAL_CODES = (
    "ROTATION_MALFORMED",
    "ROTATION_UNKNOWN_KID",
    "ROTATION_RETIRED_KID",
    "ROTATION_OVERLAP",
    "ROTATION_NO_ACTIVE_KEY",
)

ROTATION_PORT_CODE = {
    "ROTATION_MALFORMED": "PORT_INVALID_INPUT",
    "ROTATION_UNKNOWN_KID": "PORT_AUTH_FAILED",
    "ROTATION_RETIRED_KID": "PORT_AUTH_FAILED",
    "ROTATION_OVERLAP": "PORT_AUTH_FAILED",
    "ROTATION_NO_ACTIVE_KEY": "PORT_AUTH_FAILED",
}

_ISO_DATE_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}\Z")
_KID_STATES = frozenset(("active", "grace", "retired"))


def _rotation_refusal(code, detail):
    return {
        "ok": False,
        "code": code,
        "port_code": ROTATION_PORT_CODE[code],
        "retryable": False,
        "detail": detail,
    }


def parse_credential_ref(ref):
    """Split a grammar-valid reference; None instead of repairing it."""
    if not isinstance(ref, str) or not _CRED_REF_RE.match(ref):
        return None
    body = ref[len("cred://"):]
    path_part, _, query = body.partition("?")
    scope, provider_id, slot = path_part.split("/")
    parts = {"scope": scope, "provider_id": provider_id, "slot": slot}
    if query:
        for pair in query.split("&"):
            key, _, value = pair.partition("=")
            if key == "kid":
                parts["kid"] = int(value)
            elif key == "rot":
                parts["rot"] = value
    return parts


def resolve_credential_rotation(ref, slot, now):
    """Resolve a reference against one vault slot (grace_until inclusive)."""
    parts = parse_credential_ref(ref)
    if parts is None:
        return _rotation_refusal(
            "ROTATION_MALFORMED",
            "credential reference is malformed; a rotation marker must be "
            "?kid=<int> or ?rot=<YYYY-MM-DD>",
        )
    if not isinstance(now, str) or not _ISO_DATE_RE.match(now):
        return _rotation_refusal(
            "ROTATION_MALFORMED", "now must be an ISO date (YYYY-MM-DD)"
        )
    if not _is_obj(slot) or not isinstance(slot.get("keys"), list):
        return _rotation_refusal(
            "ROTATION_MALFORMED",
            "vault slot state must be an object with a keys array",
        )
    keys = slot["keys"]
    if len(keys) == 0:
        return _rotation_refusal("ROTATION_NO_ACTIVE_KEY", "vault slot has no keys")
    seen = set()
    active = 0
    grace_keys = 0
    for key in keys:
        if (
            not _is_obj(key)
            or not _is_int(key.get("kid"))
            or key["kid"] < 0
        ):
            return _rotation_refusal(
                "ROTATION_MALFORMED",
                "vault slot contains a key without a non-negative integer kid",
            )
        if key.get("state") not in _KID_STATES:
            return _rotation_refusal(
                "ROTATION_MALFORMED",
                f"vault kid {key['kid']} has an unknown state",
            )
        if key["kid"] in seen:
            return _rotation_refusal(
                "ROTATION_OVERLAP", f"vault kid {key['kid']} is listed twice"
            )
        seen.add(key["kid"])
        if key["state"] == "active":
            active += 1
        if key["state"] == "grace":
            grace_keys += 1
            until = key.get("grace_until")
            if not isinstance(until, str) or not _ISO_DATE_RE.match(until):
                return _rotation_refusal(
                    "ROTATION_MALFORMED",
                    f"vault kid {key['kid']} is in grace without an ISO grace_until",
                )
    if active > 1:
        return _rotation_refusal(
            "ROTATION_OVERLAP", "vault slot has more than one active kid"
        )
    if grace_keys > 1:
        return _rotation_refusal(
            "ROTATION_OVERLAP", "vault slot has more than one kid in grace"
        )
    if active == 0:
        return _rotation_refusal(
            "ROTATION_NO_ACTIVE_KEY", "vault slot has no active kid"
        )

    active_key = next(k for k in keys if k["state"] == "active")
    if "kid" not in parts:
        selected = active_key
    else:
        selected = next((k for k in keys if k["kid"] == parts["kid"]), None)
    if selected is None:
        return _rotation_refusal(
            "ROTATION_UNKNOWN_KID",
            f"kid {parts['kid']} is not present in the vault slot",
        )
    if selected["state"] == "retired":
        return _rotation_refusal(
            "ROTATION_RETIRED_KID",
            f"kid {selected['kid']} is retired; rotate the reference to the active kid",
        )
    if selected["state"] == "grace" and now > str(selected["grace_until"]):
        return _rotation_refusal(
            "ROTATION_RETIRED_KID",
            f"kid {selected['kid']} is past its grace_until "
            f"{selected['grace_until']}; rotation is complete",
        )
    return {
        "ok": True,
        "kid": selected["kid"],
        "pinned": "kid" in parts,
        "grace": selected["state"] == "grace",
        "rot": parts.get("rot"),
    }


def validate_rotation_binding(ref, manifest):
    """Card binding vs manifest credential_ref_format.rotation."""
    base = validate_credential_ref(ref)
    errors = list(base["errors"])
    if not _is_obj(manifest):
        errors.append("manifest must be an object")
        return {"ok": False, "errors": errors}
    fmt = manifest.get("credential_ref_format")
    rotation = fmt.get("rotation") if _is_obj(fmt) else None
    if rotation == "required":
        parts = parse_credential_ref(ref)
        if parts is not None and "kid" not in parts:
            errors.append(
                "credential_ref_format.rotation is required: the binding must pin a kid"
            )
    return {"ok": not errors, "errors": errors}
