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

from .auth import current_user
from .deps import (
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


def _build_proxy_handler(spec: ProxySpec):
    path_names = _PATH_PARAM_RE.findall(spec.path)
    core_tpl = spec.core_path or spec.path.replace("/api/", "/v1/", 1)
    user_target = (
        ("params" if spec.method in ("GET", "DELETE") else "json")
        if spec.user_in == "auto"
        else spec.user_in
    )
    query_items = list((spec.query or {}).items())
    path_types = spec.path_types or {}
    id_checks = spec.id_checks or {}
    query_clamp = spec.query_clamp or {}
    omit_falsy = set(spec.omit_falsy)
    strip_query = set(spec.strip_query)

    async def _handler(**kwargs: Any) -> Any:
        user: str = kwargs["user"]

        # 1. Path ID pattern validation (before upstream calls)
        for pname, (pattern, status, msg) in id_checks.items():
            if not pattern.fullmatch(str(kwargs[pname])):
                raise HTTPException(status, msg)

        # 2. Access guard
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

        # 3. Query parameters
        params: dict[str, Any] = {}
        if spec.user_key and user_target == "params":
            params[spec.user_key] = user
        for qname, _ in query_items:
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

        # 4. Request JSON body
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
            if spec.user_key and user_target == "json":
                json_payload[spec.user_key] = user
        elif (spec.user_key and user_target == "json") or spec.extra_json:
            json_payload = dict(spec.extra_json or {})
            if spec.user_key and user_target == "json":
                json_payload[spec.user_key] = user

        # 5. Format core path with URL-quoted segments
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

    # Build exact Python signature so FastAPI validates path/query/body params & emits faithful OpenAPI.
    sig_params: list[inspect.Parameter] = []
    annotations: dict[str, Any] = {"return": spec.response_model}
    for pname in path_names:
        ann = path_types.get(pname, str)
        sig_params.append(
            inspect.Parameter(pname, inspect.Parameter.POSITIONAL_OR_KEYWORD, annotation=ann)
        )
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

    for qname, (qann, qdefault) in query_items:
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

    _handler.__name__ = spec.name or _default_handler_name(spec)
    _handler.__qualname__ = _handler.__name__
    _handler.__signature__ = inspect.Signature(sig_params, return_annotation=spec.response_model)  # type: ignore[attr-defined]
    _handler.__annotations__ = annotations
    _handler._conclave_proxy_spec = spec  # type: ignore[attr-defined]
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
