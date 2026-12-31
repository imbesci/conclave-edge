"""Declarative core pass-through route registration with full FastAPI validation, guards, and OpenAPI fidelity."""

from __future__ import annotations

import inspect
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from edge_api.auth.current import current_user
from edge_api.deps import (
    _require_active_user,
    _require_any_admin,
    _require_permission,
    _require_platform_reader,
    _space_for,
    svc,
)

_PATH_PARAM_RE = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*)\}")


@dataclass(frozen=True)
class ProxySpec:
    """Declarative specification for a single-call edge-api -> session-svc proxy route."""

    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str
    core_path: str | None = None
    user_key: str | None = None
    user_in: Literal["auto", "params", "json"] = "auto"
    body: type[BaseModel | dict] | None = None
    body_optional: bool = False
    exclude_none: bool = False
    exclude_unset: bool = False
    body_mode: str | None = None
    extra_json: dict[str, Any] | None = None
    query: dict[str, tuple[Any, Any]] | None = None
    query_clamp: dict[str, tuple[int, int]] | None = None
    omit_falsy: tuple[str, ...] = ()
    omit_none: bool = True
    bool_as_str: bool = False
    str_query: bool = False
    strip_query: tuple[str, ...] = ()
    path_types: dict[str, Any] | None = None
    id_checks: dict[str, tuple[re.Pattern[str], int, str]] | None = None
    guard: Literal["space", "active", "any_admin", "platform_reader"] | tuple[str, ...] | None = None
    space_in_query: bool = False
    space_in_body: str | None = None
    status_code: int = 200
    response_model: Any = dict
    after: Callable[[Any], Any] | None = None
    name: str | None = None
    summary: str | None = None


def _default_handler_name(spec: ProxySpec) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", spec.path.lower()).strip("_")
    return f"proxy_{spec.method.lower()}_{slug}"


def _user_target(spec: ProxySpec) -> str:
    if spec.user_in == "auto":
        return "params" if spec.method in ("GET", "DELETE") else "json"
    return spec.user_in


async def _check_caller(spec: ProxySpec, user: str, kwargs: dict[str, Any]) -> None:
    for pname, (pattern, status, msg) in (spec.id_checks or {}).items():
        if not pattern.fullmatch(str(kwargs[pname])):
            raise HTTPException(status, msg)

    if spec.guard == "space":
        await _space_for(str(kwargs["space_id"]), user)
    elif spec.guard == "active":
        await _require_active_user(user)
    elif spec.guard == "any_admin":
        await _require_any_admin(user)
    elif spec.guard == "platform_reader":
        await _require_platform_reader(user)
    elif isinstance(spec.guard, tuple):
        await _require_permission(user, *spec.guard)

    if spec.space_in_query and kwargs.get("space_id"):
        await _space_for(str(kwargs["space_id"]), user)


def _query_params(spec: ProxySpec, user: str, kwargs: dict[str, Any]) -> dict[str, Any]:
    query_clamp = spec.query_clamp or {}
    omit_falsy, strip_query = set(spec.omit_falsy), set(spec.strip_query)
    params: dict[str, Any] = {}
    if spec.user_key and _user_target(spec) == "params":
        params[spec.user_key] = user
    for qname in spec.query or {}:
        val = kwargs[qname]
        if val is None and spec.omit_none:
            continue
        if qname in strip_query and isinstance(val, str) and not val.strip():
            continue
        if qname in omit_falsy and not val:
            continue
        if qname in query_clamp and isinstance(val, int) and not isinstance(val, bool):
            lo, hi = query_clamp[qname]
            val = max(lo, min(val, hi))
        if isinstance(val, bool) and (spec.bool_as_str or spec.str_query):
            val = "true" if val else "false"
        elif spec.str_query and not isinstance(val, str):
            val = str(val)
        params[qname] = val
    return params


async def _json_payload(spec: ProxySpec, user: str, kwargs: dict[str, Any]) -> dict[str, Any] | None:
    json_payload: dict[str, Any] | None = None
    if spec.body is not None:
        raw_body = kwargs["body"]
        if raw_body is None and spec.body_optional:
            raw_body = spec.body() if issubclass(spec.body, BaseModel) else {}
        if isinstance(raw_body, BaseModel):
            if spec.space_in_body:
                sp_val = getattr(raw_body, spec.space_in_body, None)
                if sp_val is not None:
                    await _space_for(str(sp_val), user)
            dump_kw: dict[str, Any] = {}
            if spec.exclude_none:
                dump_kw["exclude_none"] = True
            if spec.exclude_unset:
                dump_kw["exclude_unset"] = True
            if spec.body_mode:
                dump_kw["mode"] = spec.body_mode
            json_payload = raw_body.model_dump(**dump_kw)
        else:
            if spec.space_in_body and isinstance(raw_body, dict) and raw_body.get(spec.space_in_body):
                await _space_for(str(raw_body[spec.space_in_body]), user)
            json_payload = dict(raw_body)
        if spec.extra_json:
            json_payload.update(spec.extra_json)
        if spec.user_key and _user_target(spec) == "json":
            json_payload[spec.user_key] = user
    elif (spec.user_key and _user_target(spec) == "json") or spec.extra_json:
        json_payload = dict(spec.extra_json or {})
        if spec.user_key and _user_target(spec) == "json":
            json_payload[spec.user_key] = user
    return json_payload


def _handler_signature(spec: ProxySpec, path_names: list[str]) -> tuple[inspect.Signature, dict[str, Any]]:
    path_types = spec.path_types or {}
    sig_params: list[inspect.Parameter] = []
    annotations: dict[str, Any] = {"return": spec.response_model}
    for pname in path_names:
        ann = path_types.get(pname, str)
        sig_params.append(inspect.Parameter(pname, inspect.Parameter.POSITIONAL_OR_KEYWORD, annotation=ann))
        annotations[pname] = ann

    if spec.body is not None:
        if spec.body_optional:
            ann = spec.body | None
            sig_params.append(
                inspect.Parameter(
                    "body", inspect.Parameter.POSITIONAL_OR_KEYWORD, default=None, annotation=ann
                )
            )
            annotations["body"] = ann
        else:
            sig_params.append(
                inspect.Parameter("body", inspect.Parameter.POSITIONAL_OR_KEYWORD, annotation=spec.body)
            )
            annotations["body"] = spec.body

    for qname, (qann, qdefault) in (spec.query or {}).items():
        sig_params.append(
            inspect.Parameter(
                qname, inspect.Parameter.POSITIONAL_OR_KEYWORD, default=qdefault, annotation=qann
            )
        )
        annotations[qname] = qann

    sig_params.append(
        inspect.Parameter(
            "user",
            inspect.Parameter.POSITIONAL_OR_KEYWORD,
            default=Depends(current_user),
            annotation=str,
        )
    )
    annotations["user"] = str
    return inspect.Signature(sig_params, return_annotation=spec.response_model), annotations


def _build_proxy_handler(spec: ProxySpec):
    path_names = _PATH_PARAM_RE.findall(spec.path)
    core_tpl = spec.core_path or spec.path.replace("/api/", "/v1/", 1)

    async def _handler(**kwargs: Any) -> Any:
        user: str = kwargs["user"]
        await _check_caller(spec, user, kwargs)
        params = _query_params(spec, user, kwargs)
        json_payload = await _json_payload(spec, user, kwargs)

        fmt = {p: quote(str(kwargs[p]), safe="") for p in path_names}
        fmt.setdefault("user", quote(user, safe=""))
        target = core_tpl.format(**fmt)

        call_kw: dict[str, Any] = {}
        if params:
            call_kw["params"] = params
        if json_payload is not None:
            call_kw["json"] = json_payload

        res = await svc.core(spec.method, target, **call_kw)
        if spec.after is not None:
            res_after = spec.after(res)
            if inspect.isawaitable(res_after):
                await res_after
        return res

    signature, annotations = _handler_signature(spec, path_names)
    _handler.__name__ = spec.name or _default_handler_name(spec)
    _handler.__qualname__ = _handler.__name__
    _handler.__signature__ = signature
    _handler.__annotations__ = annotations
    _handler._conclave_proxy_spec = spec
    return _handler


def register_proxy_routes(router: APIRouter, specs: list[ProxySpec] | tuple[ProxySpec, ...]) -> None:
    """Register a sequence of declarative ``ProxySpec`` routes onto ``router``."""
    for spec in specs:
        handler = _build_proxy_handler(spec)
        router.add_api_route(
            spec.path,
            handler,
            methods=[spec.method],
            status_code=spec.status_code,
            name=handler.__name__,
            summary=spec.summary,
        )
