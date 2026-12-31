from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Callable
from typing import Any
from urllib.parse import quote, urlparse

import jwt

log = logging.getLogger("conclave.edge.auth")


_KID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


_REGION_RE = re.compile(r"^[a-z]{2}-[a-z]+-\d+$")


_TENANT_RE = re.compile(r"^[A-Za-z0-9.-]{3,80}$")


_DIV_SCOPE_RE = re.compile(r"^[a-z0-9][a-z0-9_]{1,48}$")


_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


_ENTRA_ALGS = ("RS256", "RS384", "RS512")


_MAX_TOKEN_BYTES = 32_768


_MAX_OVERAGE_PAGES = 10


_MAX_OVERAGE_GROUPS = 2_000


_MAX_CACHE_ENTRIES = 2_048


_MAX_GROUP_CACHE_TTL = 1_200


_CHECK_MEMBER_BATCH = 20


_FOLLOWER_POLL_STEPS = 20


_FOLLOWER_POLL_INTERVAL = 0.15


_MAX_ACCEPTED_IATS = 8


_ENTRY_DENIED_MSG = "missing required site access group"


_DEFAULT_ROLE_MAP = {
    "Conclave.SuperAdmin": "super_admin",
    "Conclave.PlatformAdmin": "platform_admin",
    "Conclave.ComplianceAdmin": "compliance_admin",
}


def _env_str(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _env_csv(name: str, default: str = "", *, lower: bool = False) -> list[str]:
    raw = _env_str(name, default)
    if lower:
        raw = raw.lower()
    return [x.strip() for x in raw.split(",") if x.strip()]


def _prune_bounded_cache(
    cache: dict[str, Any], max_entries: int, now: float, expiry_of: Callable[[Any], float]
) -> None:
    if len(cache) < max_entries:
        return
    for k in [k for k, v in list(cache.items()) if now >= expiry_of(v)]:
        cache.pop(k, None)
    if len(cache) >= max_entries:
        drop = sorted(cache.items(), key=lambda kv: expiry_of(kv[1]))[: max(1, max_entries // 10)]
        for k, _ in drop:
            cache.pop(k, None)


def _parse_json_str_map(env_name: str, *, allowed_values: set[str] | None = None) -> dict[str, str]:
    raw = _env_str(env_name)
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"{env_name} must be valid JSON: {exc}") from exc
    if not isinstance(parsed, dict) or not all(
        isinstance(k, str) and k.strip() and isinstance(v, str) and v.strip() for k, v in parsed.items()
    ):
        raise RuntimeError(f"{env_name} must be a JSON object mapping non-empty strings to strings")
    out = {k.strip(): v.strip() for k, v in parsed.items()}
    if allowed_values is not None:
        bad = {v for v in out.values() if v not in allowed_values}
        if bad:
            raise RuntimeError(
                f"{env_name} has invalid values {sorted(bad)}; expected subset of {sorted(allowed_values)}"
            )
    return out


def _validate_url(url: str, env_name: str, *, allow_insecure: bool) -> str:
    parsed = urlparse(url)
    allowed_schemes = ("https", "http") if allow_insecure else ("https",)
    if parsed.scheme not in allowed_schemes or not parsed.netloc:
        raise RuntimeError(f"{env_name} must be a valid {' or '.join(allowed_schemes)} URL")
    return url


def _derive_graph_me_url(graph_url: str) -> str:
    parsed = urlparse(graph_url)
    path = parsed.path
    for marker in ("/me/transitiveMemberOf", "/me/getMemberGroups", "/me/checkMemberGroups", "/me/"):
        if marker in path:
            me_path = path.split(marker, 1)[0] + "/me"
            break
    else:
        me_path = "/v1.0/me"
    return f"{parsed.scheme}://{parsed.netloc}{me_path}?$select=id,userPrincipalName"


def _graph_user_url(graph_url: str, external_oid: str) -> str:
    """Rewrite a delegated ``/me/...`` Graph URL to an app-only ``/users/{oid}/...`` URL."""
    parsed = urlparse(graph_url)
    safe_oid = quote(external_oid, safe="")
    path = parsed.path
    if "/me/" in path:
        new_path = path.replace("/me/", f"/users/{safe_oid}/", 1)
    elif path.endswith("/me"):
        new_path = path[:-3] + f"/users/{safe_oid}"
    else:
        new_path = path
    q = f"?{parsed.query}" if parsed.query else ""
    return f"{parsed.scheme}://{parsed.netloc}{new_path}{q}"


def _is_app_only_graph_token(graph_token: str) -> bool:
    """Detect an Entra app-only (client_credentials) JWT so we call /users/{oid}/... instead of /me."""
    if graph_token.count(".") != 2:
        return False
    try:
        claims = jwt.decode(graph_token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return False
    if not isinstance(claims, dict):
        return False
    if str(claims.get("idtyp") or "").strip().lower() == "app":
        return True
    return bool(
        claims.get("roles") and not claims.get("scp") and not claims.get("upn") and not claims.get("oid")
    )


def _parse_role_spec(spec: str) -> dict[str, str] | None:
    if spec in ("super_admin", "platform_admin", "compliance_admin"):
        return {"role": spec, "scope_id": "*"}
    if spec.startswith("division_admin:"):
        scope = spec.split(":", 1)[1].strip()
        if _DIV_SCOPE_RE.fullmatch(scope):
            return {"role": "division_admin", "scope_id": scope}
    return None
