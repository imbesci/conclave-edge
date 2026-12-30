"""Integration tests for C1 (/internal/agent-ops service auth hardening) and H6 (real core -> edge /api/tool-approvals)."""

from __future__ import annotations

def as_user(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who, "origin": "http://testserver"}


def test_internal_agent_ops_rejects_public_default_token_and_ingress_headers(client, monkeypatch):
    # C1: Hardcoded "dev-service-token" must NEVER be accepted when CONCLAVE_SERVICE_TOKEN is unset or mismatched.
    monkeypatch.setenv("CONCLAVE_SERVICE_AUTH", "static")
    monkeypatch.delenv("CONCLAVE_SERVICE_TOKEN", raising=False)
    r_unset = client.post(
        "/internal/agent-ops/file-sources/fs_1/browse",
        json={"viewer": "ana"},
        headers={"Authorization": "Bearer dev-service-token", "X-Conclave-Service": "conclave-core"},
    )
    assert r_unset.status_code == 503

    monkeypatch.setenv("CONCLAVE_SERVICE_TOKEN", "real-secret-token")
    r_bad = client.post(
        "/internal/agent-ops/file-sources/fs_1/browse",
        json={"viewer": "ana"},
        headers={"Authorization": "Bearer dev-service-token", "X-Conclave-Service": "conclave-core"},
    )
    assert r_bad.status_code == 401

    r_wrong_caller = client.post(
        "/internal/agent-ops/file-sources/fs_1/browse",
        json={"viewer": "ana"},
        headers={"Authorization": "Bearer real-secret-token", "X-Conclave-Service": "random-svc"},
    )
    assert r_wrong_caller.status_code == 403

    # C1: In k8s mode, any request bearing ALB/ingress headers (X-Forwarded-For / X-Amzn-Oidc-Data) is refused 404.
    monkeypatch.setenv("CONCLAVE_SERVICE_AUTH", "k8s")
    r_ing = client.post(
        "/internal/agent-ops/file-sources/fs_1/browse",
        json={"viewer": "ana"},
        headers={
            "Authorization": "Bearer fake-jwt",
            "X-Forwarded-For": "10.0.0.5",
        },
    )
    assert r_ing.status_code == 404


def test_tool_approvals_end_to_end_real_core_payload_schema(client):
    # H6: Validate real conclave-core payload through edge-api's typed ToolApprovalEntryOut schema
    # Regular non-admin (ben) cannot read or toggle tool approvals
    assert client.get("/api/tool-approvals", headers=as_user("ben")).status_code == 403
    assert (
        client.put(
            "/api/tool-approvals/conclave.list_rooms",
            json={"mode": "required"},
            headers=as_user("ben"),
        ).status_code
        == 403
    )

    # Division admin (ana) can view the catalog read-only (can_toggle=False) and cannot toggle
    div_res = client.get("/api/tool-approvals", headers=as_user("ana"))
    assert div_res.status_code == 200, div_res.text
    div_sample = next(r for r in div_res.json() if r["tool"] == "conclave.list_rooms")
    assert div_sample["can_toggle"] is False
    assert (
        client.put(
            "/api/tool-approvals/conclave.list_rooms",
            json={"mode": "required"},
            headers=as_user("ana"),
        ).status_code
        == 403
    )

    # Platform admin (frank) gets the live list with exact UI fields: server_id, can_toggle, effective_mode
    res = client.get("/api/tool-approvals", headers=as_user("frank"))
    assert res.status_code == 200, res.text
    rows = res.json()
    assert len(rows) >= 50
    sample = next(r for r in rows if r["tool"] == "conclave.list_rooms")
    assert sample["server_id"] == "conclave"
    assert sample["can_toggle"] is True
    assert sample["default_mode"] == "none" and sample["effective_mode"] == "none"

    # Toggle promote -> reset -> batch
    upd = client.put(
        "/api/tool-approvals/conclave.list_rooms",
        json={"mode": "required", "reason": "Edge E2E promote"},
        headers=as_user("frank"),
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["effective_mode"] == "required" and upd.json()["overridden"] is True

    rst = client.delete("/api/tool-approvals/conclave.list_rooms", headers=as_user("frank"))
    assert rst.status_code == 200, rst.text
    assert rst.json()["effective_mode"] == "none" and rst.json()["overridden"] is False

    batch = client.post(
        "/api/tool-approvals/batch",
        json={"changes": [{"tool": "monitors.read", "mode": "required"}, {"tool": "monitors.read", "mode": "default"}]},
        headers=as_user("frank"),
    )
    assert batch.status_code == 200, batch.text
    bbody = batch.json()
    assert bbody["count"] == 2 and len(bbody["updated"]) == 2
    assert bbody["updated"][-1]["effective_mode"] == "none"
