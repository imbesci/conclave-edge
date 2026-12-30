"""Structural guard ensuring every edge-api route authenticates and room routes enforce access checks."""

from __future__ import annotations

import ast
import inspect
import pathlib
from typing import Any

from fastapi.routing import APIRoute, APIWebSocketRoute
from starlette.routing import WebSocketRoute

EDGE_API_DIR = pathlib.Path(__file__).resolve().parents[1] / "services" / "edge-api" / "src" / "edge_api"

# Routes intentionally accessible without current_user / ws_user
PUBLIC_ROUTES = frozenset(
    {
        ("GET", "/healthz"),
        ("HEAD", "/healthz"),
        ("GET", "/api/auth/config"),
        ("POST", "/api/bridges/{provider}/webhook"),
        ("POST", "/api/events/ingest/{source_id}"),
        ("GET", "/api/notifications/unsubscribe"),
        ("POST", "/api/notifications/unsubscribe"),
        ("GET", "/page-content/{ticket}"),  # a two-minute ticket from core is the key
        ("GET", "/{path:path}"),
        ("HEAD", "/{path:path}"),
    }
)

# /api/spaces/{space_id} routes that legitimately delegate membership/role enforcement to core directly
SPACE_ROUTE_CORE_DELEGATED = frozenset(
    {
        ("POST", "/api/spaces/{space_id}/join"),  # validates admission in core /v1/spaces/{id}/members
        ("PATCH", "/api/spaces/{space_id}/admission"),  # validates division/compliance admin in core
        ("POST", "/api/spaces/{space_id}/close"),  # core checks membership and who may close
        ("POST", "/api/spaces/{space_id}/reopen"),  # core checks membership and who may close
        ("POST", "/api/spaces/{space_id}/admission/preview"),  # validates division/compliance admin in core
    }
)

EDGE_ACCESS_HELPERS = frozenset(
    {
        "_space_for",
        "_task_for",
        "_require_active_user",
        "_require_any_admin",
        "_require_permission",
        "_require_platform_reader",
        "store_room_file",
        # file_sources: each asks core for the source as this person first
        "browse",
        "start_sign_in",
        "finish_sign_in",
        "_launch_room_run",
        "_authorized_artifact",
        "_load_authorized_artifact_bytes",
        "list_my_space_resources",
    }
)

WS_AUTH_HELPERS = frozenset({"ws_user", "ws_user_session", "open_ws_relay"})


def _collect_routes(obj: Any, prefix: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    for r in getattr(obj, "routes", []):
        if isinstance(r, (APIRoute, APIWebSocketRoute, WebSocketRoute)):
            out.append((prefix + r.path, r))
        elif hasattr(r, "original_router"):
            sub_prefix = prefix + getattr(getattr(r, "include_context", None), "prefix", "")
            out.extend(_collect_routes(r.original_router, sub_prefix))
    return out


def _build_edge_calls() -> dict[tuple[str, str], set[str]]:
    func_calls: dict[tuple[str, str], set[str]] = {}
    for py in sorted(EDGE_API_DIR.rglob("*.py")):
        tree = ast.parse(py.read_text(), filename=str(py))
        rel = py.relative_to(EDGE_API_DIR).with_suffix("").as_posix().replace("/", ".")

        class _Visitor(ast.NodeVisitor):
            def __init__(self, rel_mod: str) -> None:
                self._rel = rel_mod

            def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
                calls = func_calls.setdefault((self._rel, node.name), set())
                for sub in ast.walk(node):
                    if isinstance(sub, ast.Call):
                        f = sub.func
                        if isinstance(f, ast.Name):
                            calls.add(f.id)
                        elif isinstance(f, ast.Attribute):
                            calls.add(f.attr)
                self.generic_visit(node)

            visit_AsyncFunctionDef = visit_FunctionDef  # type: ignore[assignment]

        _Visitor(rel).visit(tree)
    return func_calls


def test_every_edge_route_authenticates_and_checks_space_access(client):
    from edge_api.app import app

    func_calls = _build_edge_calls()
    routes = _collect_routes(app)
    assert len(routes) > 150, f"Expected full edge-api route table, found only {len(routes)}"

    unauthenticated: list[str] = []
    unchecked_space_routes: list[str] = []
    unverified_api_routes: list[str] = []

    for full_path, route in sorted(routes, key=lambda x: (x[0], sorted(getattr(x[1], "methods", ["WS"])))):
        ep = route.endpoint
        mod = ep.__module__.replace("edge_api.", "")
        fn = ep.__name__
        methods = sorted(getattr(route, "methods", ["WS"]))
        sig = inspect.signature(ep)
        dep_names = [
            getattr(p.default.dependency, "__name__", "")
            for p in sig.parameters.values()
            if hasattr(p.default, "dependency") and p.default.dependency is not None
        ]
        proxy_spec = getattr(ep, "_conclave_proxy_spec", None)
        calls = func_calls.get((mod, fn), set())
        has_auth = (
            ("current_user" in dep_names)
            or (full_path.startswith("/internal/agent-ops/") and "_require_internal_core" in dep_names)
            or bool(calls & WS_AUTH_HELPERS)
            or ("_current_user" in calls)
        )

        for method in methods:
            if (method, full_path) in PUBLIC_ROUTES:
                continue
            if not has_auth:
                unauthenticated.append(f"{method} {full_path} ({mod}.{fn})")
                continue

            if proxy_spec is not None:
                # Declarative proxy routes always invoke svc.core(...) with authenticated user;
                # verify space routes declare guard="space" unless explicitly core-delegated,
                # and verify non-space specs forward user identity via user_key, guard, or {user} in core_path.
                if (
                    full_path.startswith("/api/spaces/{space_id}")
                    and (method, full_path) not in SPACE_ROUTE_CORE_DELEGATED
                    and proxy_spec.guard != "space"
                ):
                    unchecked_space_routes.append(f"{method} {full_path} (ProxySpec guard={proxy_spec.guard!r})")
                elif not (
                    proxy_spec.user_key
                    or proxy_spec.guard
                    or (proxy_spec.core_path and "{user}" in proxy_spec.core_path)
                ):
                    unverified_api_routes.append(f"{method} {full_path} (ProxySpec without user_key/guard/{{user}})")
                continue

            if full_path.startswith("/api/spaces/{space_id}"):
                if (method, full_path) not in SPACE_ROUTE_CORE_DELEGATED and not (
                    calls & {"_space_for", "_launch_room_run", "store_room_file"}
                ):
                    unchecked_space_routes.append(f"{method} {full_path} ({mod}.{fn})")
            elif full_path.startswith("/api/") and not (calls & (EDGE_ACCESS_HELPERS | {"core", "core_stream"})):
                # Every non-space /api route must either call core (passing viewer/actor) or call a shared edge access helper
                unverified_api_routes.append(f"{method} {full_path} ({mod}.{fn})")

    assert not unauthenticated, "Unauthenticated edge routes:\n- " + "\n- ".join(unauthenticated)
    assert not unchecked_space_routes, (
        "Edge /api/spaces/{space_id} routes skipping _space_for:\n- " + "\n- ".join(unchecked_space_routes)
    )
    assert not unverified_api_routes, (
        "Edge /api routes skipping core viewer forwarding and shared access helpers:\n- "
        + "\n- ".join(unverified_api_routes)
    )
