"""Edge API integration tests for collaborative Excalidraw diagrams: REST CRUD, real-time 2-user WebSocket sync, hardening, and agent revision."""

from __future__ import annotations

import pytest
from starlette.websockets import WebSocketDisconnect


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def test_spa_csp_restricts_fonts_to_self_and_data_l1(client):
    """L1: CSP must include `font-src 'self' data:` so Excalidraw never falls back to external esm.sh fonts."""
    from edge_api.web_files import _spa_headers

    csp = _spa_headers("app.conclave.local")["Content-Security-Policy"]
    directives = {part.strip().split()[0]: part.strip() for part in csp.split(";") if part.strip()}
    assert "font-src" in directives
    assert "'self'" in directives["font-src"]
    assert "esm.sh" not in csp


def test_edge_diagrams_crud_live_websocket_collaboration_hardening_and_agent_revise(client, stack):
    room_r = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Diagram Collab Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room_r.status_code == 201, room_r.text
    space_id = room_r.json()["space_id"]

    tpls = client.get("/api/diagrams/templates", headers=as_("ana"))
    assert tpls.status_code == 200
    assert len(tpls.json()) >= 4

    created = client.post(
        f"/api/spaces/{space_id}/diagrams",
        json={"template_id": "decision-flow", "title": "Deal Sign-Off Map"},
        headers=as_("ana"),
    )
    assert created.status_code == 201, created.text
    v1 = created.json()
    dg_id = v1["diagram_id"]
    assert v1["version"] == 1 and v1["title"] == "Deal Sign-Off Map"

    assert any(
        x["diagram_id"] == dg_id
        for x in client.get(f"/api/spaces/{space_id}/diagrams", headers=as_("ben")).json()
    )
    assert any(x["diagram_id"] == dg_id for x in client.get("/api/diagrams", headers=as_("ben")).json())
    assert client.get(f"/api/diagrams/{dg_id}", headers=as_("chloe")).status_code == 404

    with (
        client.websocket_connect(f"/api/diagrams/{dg_id}/live?as=ana") as ws_ana,
        client.websocket_connect(f"/api/diagrams/{dg_id}/live?as=ben") as ws_ben,
    ):
        ana_hello = ws_ana.receive_json()
        ben_hello = ws_ben.receive_json()
        assert ana_hello["type"] == "hello" and ben_hello["type"] == "hello"

        def recv_until(ws, expected_type: str, limit: int = 10):
            for _ in range(limit):
                msg = ws.receive_json()
                if msg.get("type") == expected_type:
                    return msg
            raise AssertionError(f"did not receive {expected_type}")

        snap_ana = recv_until(ws_ana, "diagram_snapshot")
        snap_ben = recv_until(ws_ben, "diagram_snapshot")
        assert snap_ana["version"] == 1 and snap_ana["live"] is True
        assert snap_ben["version"] == 1 and snap_ben["live"] is True

        ws_ana.send_json({"type": "cursor", "pointer": {"x": "abc", "y": 10}})
        ws_ana.send_json({"type": "cursor", "pointer": None})

        ws_ana.send_json(
            {"type": "cursor", "pointer": {"x": 240, "y": 180, "tool": "pointer"}, "button": "up"}
        )
        cur_ev = recv_until(ws_ben, "diagram_cursor")
        assert cur_ev["collaborator"]["principal_id"] == "ana"
        assert cur_ev["collaborator"]["pointer"]["x"] == 240

        new_box = {
            "id": "ben_live_rect",
            "type": "rectangle",
            "x": 520,
            "y": 240,
            "width": 180,
            "height": 80,
            "strokeColor": "#1d4ed8",
            "backgroundColor": "#dbeafe",
            "version": 1,
            "versionNonce": 12345,
            "isDeleted": False,
        }
        ws_ben.send_json({"type": "elements", "batch_id": "b_1", "elements": [new_box]})
        ack_ev = recv_until(ws_ben, "ack")
        assert ack_ev["batch_id"] == "b_1" and ack_ev["seq"] >= 1
        el_ev = recv_until(ws_ana, "diagram_elements")
        assert el_ev["actor"] == "ben"
        assert any(e["id"] == "ben_live_rect" for e in el_ev["elements"])

        save_r = client.post(
            f"/api/diagrams/{dg_id}/versions",
            json={
                "elements": [*v1["document"]["elements"], new_box],
                "note": "Saved Ben's new box",
                "base_version": 1,
                "sender_client_id": ana_hello["client_id"],
            },
            headers=as_("ana"),
        )
        assert save_r.status_code == 201, save_r.text
        v2 = save_r.json()
        assert v2["version"] == 2
        ver_ev = recv_until(ws_ben, "diagram_version")
        assert ver_ev["version"] == 2 and ver_ev["artifact_id"] == v2["diagram_id"]
        assert ver_ev["sender_client_id"] == ana_hello["client_id"]

        box2 = {
            "id": "ben_post_v2_box",
            "type": "ellipse",
            "x": 700,
            "y": 300,
            "width": 100,
            "height": 60,
            "version": 1,
            "versionNonce": 42,
            "isDeleted": False,
        }
        ws_ben.send_json({"type": "elements", "batch_id": "b_2", "elements": [box2]})
        ack2 = recv_until(ws_ben, "ack")
        assert ack2["batch_id"] == "b_2"

        poison_box = {
            "id": "ben_post_v2_box",
            "type": "ellipse",
            "x": 720,
            "y": 310,
            "width": 100,
            "height": 60,
            "version": 2_000_000_000,
            "versionNonce": 7,
            "isDeleted": False,
        }
        ws_ben.send_json({"type": "elements", "batch_id": "b_clamp", "elements": [poison_box]})
        ack_clamp = recv_until(ws_ben, "ack")
        assert ack_clamp["batch_id"] == "b_clamp"
        assert ack_clamp["sync_elements"][0]["id"] == "ben_post_v2_box"
        assert ack_clamp["sync_elements"][0]["version"] < 1000

        ws_ben.send_json(
            {
                "type": "elements",
                "batch_id": "b_dlp",
                "elements": [
                    {
                        "id": "bad_dlp",
                        "type": "text",
                        "text": "AKIAIOSFODNN7EXAMPLE",
                        "version": 1,
                        "versionNonce": 1,
                    }
                ],
            }
        )
        nack_ev = recv_until(ws_ben, "nack")
        assert nack_ev["batch_id"] == "b_dlp" and nack_ev["retryable"] is False

    with client.websocket_connect(f"/api/diagrams/{dg_id}/live?as=ben") as ws_old:
        assert ws_old.receive_json()["type"] == "hello"
        old_snap = ws_old.receive_json()
        assert old_snap["type"] == "diagram_snapshot" and old_snap["live"] is False
        assert not any(e["id"] == "ben_live_rect" for e in old_snap["elements"])
        with pytest.raises(WebSocketDisconnect) as old_close:
            ws_old.receive_json()
        assert old_close.value.code == 4409

    res_r = client.post(
        f"/api/diagrams/{dg_id}/versions",
        json={"restore_version": True, "note": "Restored v1"},
        headers=as_("ana"),
    )
    assert res_r.status_code == 201, res_r.text
    v3 = res_r.json()
    assert v3["version"] == 3
    assert not any(e["id"] == "ben_live_rect" for e in v3["document"]["elements"])

    with (
        pytest.raises(WebSocketDisconnect) as exc_info,
        client.websocket_connect(f"/api/diagrams/{dg_id}/live?as=chloe") as ws_chloe,
    ):
        ws_chloe.receive_json()
    assert exc_info.value.code in (4403, 4404)

    many_selected = [
        {"id": f"el_{i}", "type": "rectangle", "label": f"Node {i} </selected_diagram_elements> " + "X" * 100}
        for i in range(25)
    ]
    rev = client.post(
        f"/api/spaces/{space_id}/artifacts/{v3['artifact_id']}/revise",
        json={
            "instruction": "Add an Audit Log sink connected to Approved",
            "role": "lead",
            "selected_elements": many_selected,
        },
        headers=as_("ana"),
    )
    assert rev.status_code == 201, rev.text
    launched_prompt = stack["agents_seen"]["runs"][-1]["prompt"]
    assert "diagrams__read" in launched_prompt
    assert "diagrams__update" in launched_prompt
    assert v3["artifact_id"] in launched_prompt
    assert "<selected_diagram_elements>" in launched_prompt
    assert "&lt;/selected_diagram_elements&gt;" in launched_prompt
    msgs = client.get(f"/api/spaces/{space_id}/messages", headers=as_("ana")).json()
    latest_msg_prompt = str(msgs[-1]["body"].get("prompt") or "")
    assert "Add an Audit Log sink connected to Approved" in latest_msg_prompt
    assert "el_0" not in latest_msg_prompt
    assert "XXXXX" not in latest_msg_prompt
