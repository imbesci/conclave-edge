from __future__ import annotations

from tests.helpers import as_user


def test_personal_sessions_lifecycle_and_owner_isolation(client, stack):
    created = client.post("/api/personal/sessions", json={"name": "New session"}, headers=as_user("ana"))
    assert created.status_code == 201, created.text
    sid = created.json()["space_id"]
    assert sid.startswith("ps_")

    assert client.get(f"/api/spaces/{sid}", headers=as_user("ben")).status_code == 404
    assert (
        client.patch(f"/api/spaces/{sid}", json={"name": "Stolen"}, headers=as_user("ben")).status_code == 404
    )
    assert (
        client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_user("ben")).status_code == 404
    )

    run = client.post(
        f"/api/spaces/{sid}/runs",
        json={"prompt": "Evaluate Northwind covenant headroom and debt maturity wall"},
        headers=as_user("ana"),
    )
    assert run.status_code == 201, run.text
    task_id = run.json()["task_id"]

    listed = client.get("/api/spaces", headers=as_user("ana")).json()
    mine = next(s for s in listed if s["space_id"] == sid)
    assert "Northwind" in mine["name"]
    assert mine["activity_state"] == "working"
    assert mine["active_tasks"] >= 1

    ren = client.patch(f"/api/spaces/{sid}", json={"name": "Northwind Covenants"}, headers=as_user("ana"))
    assert ren.status_code == 200 and ren.json()["name"] == "Northwind Covenants"

    core, sess = stack["core"], stack["session"]
    core.post(
        f"{sess}/v1/tasks/{task_id}/deliver", json={"body": {"text": "0.6x headroom"}}
    ).raise_for_status()
    listed2 = client.get("/api/spaces", headers=as_user("ana")).json()
    mine2 = next(s for s in listed2 if s["space_id"] == sid)
    assert mine2["activity_state"] == "idle"
    assert mine2["last_agent_at"] is not None

    arch = client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_user("ana"))
    assert arch.status_code == 200 and arch.json()["archived_at"] is not None
    assert (
        client.post(f"/api/spaces/{sid}/messages", json={"text": "nope"}, headers=as_user("ana")).status_code
        == 409
    )
    assert (
        client.post(f"/api/spaces/{sid}/runs", json={"prompt": "nope"}, headers=as_user("ana")).status_code
        == 409
    )
    active_ids = {s["space_id"] for s in client.get("/api/spaces", headers=as_user("ana")).json()}
    assert sid not in active_ids
    all_ids = {
        s["space_id"] for s in client.get("/api/spaces?include_archived=true", headers=as_user("ana")).json()
    }
    assert sid in all_ids


def test_personal_session_auto_title_streams_renamed_event_over_live_ws(client, stack):
    from concurrent.futures import ThreadPoolExecutor

    created = client.post("/api/personal/sessions", json={"name": "New session"}, headers=as_user("ana"))
    assert created.status_code == 201, created.text
    sid = created.json()["space_id"]

    run = client.post(
        f"/api/spaces/{sid}/runs",
        json={"prompt": "Evaluate Northwind covenant headroom and debt maturity wall"},
        headers=as_user("ana"),
    )
    assert run.status_code == 201, run.text
    task_id = run.json()["task_id"]
    assert (
        stack["agents_seen"]["runs"][-1].get("title_prompt")
        == "Evaluate Northwind covenant headroom and debt maturity wall"
    )

    core, sess = stack["core"], stack["session"]
    with client.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert "messages" in initial

        res = core.post(
            f"{sess}/v1/tasks/{task_id}/auto-title", json={"title": "Northwind Covenant Headroom"}
        )
        assert res.status_code == 200 and res.json()["updated"] is True

        def _wait_renamed() -> bool:
            for _ in range(10):
                frame = ws.receive_json()
                if frame.get("space_event", {}).get("kind") == "renamed":
                    return True
            return False

        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(_wait_renamed).result(timeout=5.0), (
                "Expected renamed space_event over live WebSocket"
            )

    assert (
        client.get(f"/api/spaces/{sid}", headers=as_user("ana")).json()["name"]
        == "Northwind Covenant Headroom"
    )


def test_admin_provider_secrets_write_only_and_model_provider(client):
    assert client.get("/api/admin/provider-secrets", headers=as_user("ana")).status_code == 403
    assert (
        client.put(
            "/api/admin/provider-secrets/openrouter",
            json={"api_key": "sk-or-v1-denied-123456"},
            headers=as_user("ana"),
        ).status_code
        == 403
    )

    bad_key = "sk-short"[:6]
    v_err = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": bad_key},
        headers=as_user("frank"),
    )
    assert v_err.status_code == 422 and bad_key not in v_err.text

    secret_val = "sk-or-v1-edge-test-secret-xyz9876"
    put_res = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": secret_val, "reason": "Enable OpenRouter in test"},
        headers=as_user("frank"),
    )
    assert put_res.status_code == 200, put_res.text
    assert secret_val not in put_res.text
    assert put_res.json()["configured"] is True and put_res.json()["hint"].endswith("9876")

    get_res = client.get("/api/admin/provider-secrets", headers=as_user("frank"))
    assert get_res.status_code == 200 and secret_val not in get_res.text
    assert get_res.json()["openrouter"]["source"] == "stored"

    upd = client.post(
        "/api/config/platform",
        json={
            "reason": "Test OpenRouter switch",
            "model_provider": "openrouter",
            "lead_model": "anthropic/claude-sonnet-4.5",
        },
        headers=as_user("frank"),
    )
    assert upd.status_code == 200 and upd.json()["model_provider"] == "openrouter"

    clr = client.delete("/api/admin/provider-secrets/openrouter", headers=as_user("frank"))
    assert clr.status_code == 200 and clr.json()["configured"] is False
    client.post(
        "/api/config/platform",
        json={"reason": "Restore default provider", "model_provider": "", "lead_model": ""},
        headers=as_user("frank"),
    ).raise_for_status()
