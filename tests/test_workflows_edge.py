"""Edge API tests for public webhook ingress, autonomous workflows, per-user OAuth connections, and Daily Digest."""

from __future__ import annotations

import hashlib
import hmac
import json


def _as(user: str) -> dict[str, str]:
    return {"X-Conclave-User": user}


def test_public_webhook_ingress_hmac_and_bearer_and_samesite_exemption(client, stack):
    # Frank (platform_admin) creates a bearer_secret webhook source and an hmac_sha256 source
    r1 = client.post(
        "/api/event-sources",
        headers=_as("frank"),
        json={
            "source_id": "edge_bearer_hook",
            "display_name": "External CRM Webhook",
            "kind": "webhook",
            "auth_mode": "bearer_secret",
            "mapping": {"event_type_path": "kind", "default_event_type": "crm.updated"},
        },
    )
    assert r1.status_code == 200, r1.text
    client.put(
        "/api/event-sources/edge_bearer_hook/secret",
        headers=_as("frank"),
        json={"secret": "bearer_webhook_secret_2026"},
    )

    # Cross-site POST with NO Authorization MUST fail 401 (never accidentally match internal edge service token!)
    no_auth = client.post(
        "/api/events/ingest/edge_bearer_hook",
        headers={"Origin": "https://vendor.example", "Content-Type": "application/json"},
        content=b'{"kind":"crm.meeting_ended"}',
    )
    assert no_auth.status_code == 401, no_auth.text

    # Valid external Bearer token passes through X-Conclave-Webhook-Authorization cleanly
    ok_bearer = client.post(
        "/api/events/ingest/edge_bearer_hook",
        headers={
            "Origin": "https://vendor.example",
            "Authorization": "Bearer bearer_webhook_secret_2026",
            "Content-Type": "application/json",
        },
        content=b'{"kind":"crm.meeting_ended","id":"m-1"}',
    )
    assert ok_bearer.status_code == 200, ok_bearer.text
    assert ok_bearer.json()["event_type"] == "crm.meeting_ended"

    # HMAC source using a non-X-* header (Stripe-Signature) verifies M7 arbitrary header forwarding
    r2 = client.post(
        "/api/event-sources",
        headers=_as("frank"),
        json={
            "source_id": "edge_hmac_hook",
            "display_name": "VDR Webhook",
            "kind": "webhook",
            "auth_mode": "hmac_sha256",
            "signature_header": "Stripe-Signature",
        },
    )
    assert r2.status_code == 200, r2.text
    secret = "vdr_hmac_secret_key_999"
    client.put("/api/event-sources/edge_hmac_hook/secret", headers=_as("frank"), json={"secret": secret})
    raw = json.dumps({"event_type": "vdr.question_received", "id": "q-1"}).encode()
    sig = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    ok_hmac = client.post(
        "/api/events/ingest/edge_hmac_hook",
        headers={"Origin": "https://datasite.example", "Content-Type": "application/json", "Stripe-Signature": sig},
        content=raw,
    )
    assert ok_hmac.status_code == 200, ok_hmac.text
    assert ok_hmac.json()["event_type"] == "vdr.question_received"

    # L3: deeply nested (>32) unauthenticated payload is NOT rejected 400 pre-auth by _JsonSafetyMiddleware;
    # it reaches core auth and returns uniform 401.
    deep_json = ("[" * 40 + "1" + "]" * 40).encode()
    unauth_deep = client.post(
        "/api/events/ingest/edge_hmac_hook",
        headers={"Origin": "https://attacker.example", "Content-Type": "application/json"},
        content=deep_json,
    )
    assert unauth_deep.status_code == 401, unauth_deep.text


def test_workflows_user_oauth_and_digest_edge_flow(client, stack):
    core = stack["core"]
    session_url = stack["session"]

    # 1. Per-user OAuth connection via edge
    c_resp = client.post(
        "/api/connectors",
        headers=_as("frank"),
        json={
            "server_id": "edge_cal",
            "display_name": "Personal Calendar",
            "url": "https://calendar.example/mcp",
            "access_mode": "read_only",
            "auth_type": "user_oauth",
            "allow_shared_room_reads": False,
            "enabled": True,
        },
    )
    assert c_resp.status_code == 200, c_resp.text

    put_tok = client.put(
        "/api/connectors/edge_cal/my-token",
        headers=_as("ana"),
        json={"token": "ana_oauth_token_abcdef1234567890"},
    )
    assert put_tok.status_code == 200, put_tok.text
    ana_conns = client.get("/api/connectors/my-connections", headers=_as("ana")).json()
    ben_conns = client.get("/api/connectors/my-connections", headers=_as("ben")).json()
    assert any(c["server_id"] == "edge_cal" and c["connected"] is True for c in ana_conns)
    assert any(c["server_id"] == "edge_cal" and c["connected"] is False for c in ben_conns)

    # 2. User-level & division-level workflow agents via edge
    wf = client.post(
        "/api/workflows",
        headers=_as("ana"),
        json={
            "name": "Ana Keep Warm",
            "scope": "user",
            "write_policy": "propose_writes",
            "output_mode": "digest",
            "instructions": "Check stale clients over 8 weeks.",
            "triggers": [{"kind": "cron", "cron_expr": "0 8 * * 1-5", "timezone": "America/New_York"}],
        },
    )
    assert wf.status_code == 201, wf.text
    wf_id = wf.json()["workflow_id"]

    # Ben cannot see Ana's personal workflow
    ben_wfs = client.get("/api/workflows", headers=_as("ben")).json()
    assert not any(w["workflow_id"] == wf_id for w in ben_wfs)

    # Run Ana's workflow and publish a digest item through core task API
    run = client.post(f"/api/workflows/{wf_id}/run", headers=_as("ana"), json={"input": "Run now"})
    assert run.status_code == 201, run.text
    claimed = core.post(f"{session_url}/v1/launches/claim", json={"limit": 10}).json()
    task_id = next(c["task_id"] for c in claimed if c["launch_id"] == run.json()["launch_id"])
    dig = core.post(
        f"{session_url}/v1/tasks/{task_id}/digest",
        json={
            "title": "ABC Limited FY26 Sales Jump",
            "summary": "Great conversation hook for your upcoming check-in.",
            "relevance_score": 82,
            "suggested_action": "Draft check-in email",
            "suggested_prompt": "Draft a warm check-in email to ABC Limited.",
        },
    )
    assert dig.status_code == 200, dig.text
    item_id = dig.json()["item_id"]

    # Ana sees the item in her Daily Digest; Ben does not (personal space)
    ana_dig = client.get("/api/digest", headers=_as("ana")).json()
    assert any(i["item_id"] == item_id for i in ana_dig["items"])
    ben_dig = client.get("/api/digest", headers=_as("ben")).json()
    assert not any(i["item_id"] == item_id for i in ben_dig["items"])

    # Ana dismisses it via edge
    patch = client.patch(f"/api/digest/{item_id}", headers=_as("ana"), json={"status": "dismissed"})
    assert patch.status_code == 200
    ana_dig_after = client.get("/api/digest", headers=_as("ana")).json()
    assert not any(i["item_id"] == item_id for i in ana_dig_after["items"])

    core.post(f"{session_url}/v1/tasks/{task_id}/status", json={"status": "cancelled"})
    client.delete("/api/connectors/edge_cal", headers=_as("frank"))
