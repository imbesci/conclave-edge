from __future__ import annotations

import hashlib
import hmac
import json
import time

from tests.helpers import as_user, create_room, minimal_pdf, minimal_xlsx
from tests.rooms.basics.helpers import _XLSX_MIME, _create_approval, _intern_label, _upload, _zip_bytes


def test_citations_and_channel_bridge_webhook_flow(client, stack):
    core, s = stack["core"], stack["session"]
    cr_lbl = _intern_label(stack, all_of=["credit"])
    room = create_room(client, "ana", "F5 Citations & Bridge", ["ben"])

    task_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Inspect Northwind memo"}, headers=as_user("ana")
    ).json()["task_id"]
    core.post(
        f"{s}/v1/tasks/{task_id}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "object_ref": "edge-memo-1",
                    "label_id": cr_lbl,
                    "evidence": {
                        "kind": "passage",
                        "title": "Edge Credit Memo",
                        "query": "Northwind",
                        "text": "Northwind net exposure is $15m.",
                    },
                }
            ],
        },
    ).raise_for_status()
    msg = core.post(
        f"{s}/v1/tasks/{task_id}/deliver", json={"body": {"text": "Northwind net exposure is $15m."}}
    ).json()

    cite_params = {"server": "docs", "object_ref": "edge-memo-1", "message_id": msg["message_id"]}
    c_ok = client.get("/api/citations", params=cite_params, headers=as_user("ben"))
    assert c_ok.status_code == 200, c_ok.text
    assert c_ok.json()["verified_live"] is True and "15m" in c_ok.json()["evidence"]["text"]
    assert (
        client.get(
            "/api/citations",
            params={"server": "..", "object_ref": f"tasks/{task_id}/sources", "task_id": task_id},
            headers=as_user("chloe"),
        ).status_code
        == 400
    )
    assert client.get("/api/citations", params=cite_params, headers=as_user("chloe")).status_code == 404

    personal = next(
        sp["space_id"]
        for sp in client.get("/api/spaces", headers=as_user("ana")).json()
        if sp["kind"] == "personal"
    )
    assert (
        client.post(
            "/api/channel-bindings",
            json={"space_id": personal, "provider": "teams", "external_channel_id": "19:pers"},
            headers=as_user("ana"),
        ).status_code
        == 403
    )

    created = client.post(
        "/api/channel-bindings",
        json={
            "space_id": room,
            "provider": "teams",
            "external_channel_id": "19:edge-room@thread.tacv2",
            "external_channel_name": "#edge-room-teams",
            "allowed_external_users": {"teams:aad:ben": "ben", "teams:aad:ana": "ana"},
            "post_agent_answers": True,
            "post_approvals": True,
        },
        headers=as_user("ben"),
    )
    assert created.status_code == 201, created.text
    binding = created.json()
    bid, secret = binding["binding_id"], binding["signing_secret"]

    def get_binding(who: str) -> dict:
        return next(
            b
            for b in client.get(f"/api/channel-bindings?space_id={room}", headers=as_user(who)).json()
            if b["binding_id"] == bid
        )

    assert get_binding("ana")["my_pending_links"] == ["teams:aad:ana"]
    assert (
        client.post(
            f"/api/channel-bindings/{bid}/confirm-link",
            json={"external_user_id": "teams:aad:ana"},
            headers=as_user("ana"),
        ).status_code
        == 200
    )
    ana_post = get_binding("ana")
    assert ana_post["my_pending_links"] == [] and ana_post["my_confirmed_links"] == ["teams:aad:ana"]

    edge_pol = client.post(
        "/api/approval-policies",
        json={
            "name": "Edge Bridge Test Email",
            "owner_tier": "compliance",
            "tool_pattern": "actions.email_send",
            "space_id": room,
            "stages": [{"role": "requester"}],
        },
        headers=as_user("elena"),
    )
    assert edge_pol.status_code == 201, edge_pol.text
    edge_pol_id = edge_pol.json()["policy_id"]
    client.put(
        f"/api/approval-policies/{edge_pol_id}/outside", json={"allowed": True}, headers=as_user("elena")
    ).raise_for_status()
    client.patch(
        "/api/notification-channels/teams", json={"allow_decisions": True}, headers=as_user("frank")
    ).raise_for_status()
    try:
        t2 = client.post(
            f"/api/spaces/{room}/runs", json={"prompt": "Email ana from bridge"}, headers=as_user("ben")
        ).json()["task_id"]
        apr_id = _create_approval(
            stack,
            t2,
            args_digest="sha256:edge-bridge-1",
            summary={"action": "Send email", "to": ["ana"], "subject": "Bridge test", "body": "SECRET_BODY"},
        )["approval_id"]

        delivs = client.get(f"/api/channel-bindings/{bid}/deliveries", headers=as_user("ana")).json()
        assert any(d["kind"] == "approval_card" and d["reference_id"] == apr_id for d in delivs)
        assert "SECRET_BODY" not in json.dumps(delivs)

        def sign_and_post(payload: dict, bad_sig: bool = False, ts_override: str | None = None):
            raw = json.dumps(payload, separators=(",", ":"), sort_keys=True)
            ts = ts_override or str(int(time.time()))
            sig = (
                "sha256=invalid"
                if bad_sig
                else "sha256=" + hmac.new(secret.encode(), f"{ts}.{raw}".encode(), hashlib.sha256).hexdigest()
            )
            return client.post(
                "/api/bridges/teams/webhook",
                content=raw,
                headers={
                    "Content-Type": "application/json",
                    "X-Conclave-Bridge-Timestamp": ts,
                    "X-Conclave-Bridge-Signature": sig,
                },
            )

        ap_payload = {
            "binding_id": bid,
            "external_user_id": "teams:aad:ben",
            "action": "approval_decide",
            "approval_id": apr_id,
            "allow": True,
        }
        assert sign_and_post(ap_payload, bad_sig=True).status_code == 401
        ts_fixed = str(int(time.time()))
        ok = sign_and_post(ap_payload, ts_override=ts_fixed)
        assert ok.status_code == 200, ok.text
        assert ok.json()["approval"]["status"] == "approved"
        assert "SECRET_BODY" not in ok.text, "H1: webhook response must never leak email draft body"
        assert apr_id in stack["agents_seen"]["routed"]
        assert sign_and_post(ap_payload, ts_override=ts_fixed).status_code == 401

        ask_res = sign_and_post(
            {
                "binding_id": bid,
                "external_user_id": "teams:aad:ben",
                "action": "ask",
                "text": "Check Northwind from Teams webhook",
            }
        )
        assert ask_res.status_code == 200, ask_res.text
        assert ask_res.json()["run"]["task_id"].startswith("t_")
        assert "can_ask" not in stack["agents_seen"]["runs"][-1]
    finally:
        client.patch(
            "/api/notification-channels/teams", json={"allow_decisions": False}, headers=as_user("frank")
        ).raise_for_status()
        client.delete(f"/api/approval-policies/{edge_pol_id}", headers=as_user("elena")).raise_for_status()
        client.delete(f"/api/channel-bindings/{bid}", headers=as_user("ben")).raise_for_status()


def test_in_room_file_upload_security_preview_epoch_isolation_and_live_stream(client, stack):
    core, s = stack["core"], stack["session"]
    room = create_room(client, "ana", "Upload & Stream Room", ["ben"])

    pdf_bytes = minimal_pdf(["Page 1 Northwind Covenant EBITDA 215M", "Page 2 Senior Notes Refinancing 2029"])
    up_pdf = _upload(
        client,
        room,
        "cim-deck.pdf",
        pdf_bytes,
        mime="application/pdf",
        post_message="true",
        caption="Uploaded CIM",
    )
    assert up_pdf.status_code == 201, up_pdf.text
    pdf_art = up_pdf.json()
    assert pdf_art["page_count"] == 2 and pdf_art["chunk_count"] == 2 and pdf_art["message_id"]

    prev = client.get(f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_user("ben"))
    assert prev.status_code == 200, prev.text
    assert [c["page"] for c in prev.json()["chunks"]] == [1, 2]
    assert "Covenant EBITDA 215M" in prev.json()["chunks"][0]["text"]
    assert client.get(f"/api/artifacts/{pdf_art['artifact_id']}", headers=as_user("ben")).content == pdf_bytes

    xlsx_bytes = minimal_xlsx({"Valuation": [["Issuer", 215], ["Northwind", 215]]})
    up_xlsx = _upload(client, room, "model.xlsx", xlsx_bytes, "ben", mime=_XLSX_MIME, post_message="false")
    assert up_xlsx.status_code == 201, up_xlsx.text
    xlsx_prev = client.get(
        f"/api/spaces/{room}/files/{up_xlsx.json()['artifact_id']}/preview", headers=as_user("ana")
    ).json()
    assert xlsx_prev["meta"]["sheets"] == ["Valuation"] and "Northwind" in xlsx_prev["chunks"][0]["text"]

    for name, payload, mime in (
        ("evil.exe", b"MZ\x90\x00", "application/octet-stream"),
        ("fake.pdf", b"not-a-pdf", "application/pdf"),
        ("slip.xlsx", _zip_bytes({"../escape.xml": "<x/>"}), "application/octet-stream"),
        (
            "xxe.xlsx",
            _zip_bytes(
                {"xl/worksheets/sheet1.xml": '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w/>'}
            ),
            "application/octet-stream",
        ),
        (
            "late_xxe.xlsx",
            _zip_bytes(
                {
                    "xl/worksheets/sheet1.xml": f"<!-- {'x' * 5000} --><!DOCTYPE foo [<!ENTITY xxe SYSTEM 'file:///etc/passwd'>]><w/>"
                }
            ),
            "application/octet-stream",
        ),
        ("badxml.xlsx", _zip_bytes({"xl/worksheets/sheet1.xml": "<broken"}), "application/octet-stream"),
        ("deep.json", ("[" * 2500 + "]" * 2500).encode(), "application/json"),
        ("bigcell.csv", b"a,b\n" + b"x" * 140_000 + b",1\n", "text/csv"),
    ):
        assert _upload(client, room, name, payload, mime=mime).status_code == 400, f"expected 400 for {name}"

    assert (
        client.post(
            f"/api/spaces/{room}/files",
            content=b"x",
            headers={
                **as_user("ana"),
                "content-length": str(110 * 1024 * 1024),
                "content-type": "multipart/form-data; boundary=x",
            },
        ).status_code
        == 413
    )
    assert (
        client.post(
            f"/api/spaces/{room}/runs",
            json={"prompt": "Test", "artifact_ids": ["../spaces/div-credit/messages"]},
            headers=as_user("ana"),
        ).status_code
        == 422
    )

    assert (
        client.get(
            f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_user("chloe")
        ).status_code
        == 404
    )
    assert client.get(f"/api/artifacts/{pdf_art['artifact_id']}", headers=as_user("chloe")).status_code == 404

    run = client.post(
        f"/api/spaces/{room}/runs",
        json={"prompt": "Check uploaded CIM", "artifact_ids": [pdf_art["artifact_id"]]},
        headers=as_user("ana"),
    )
    assert run.status_code == 201, run.text
    tid = run.json()["task_id"]
    srch = core.post(f"{s}/v1/tasks/{tid}/room-files/search", json={"query": "Covenant EBITDA", "k": 5})
    assert srch.status_code == 200, srch.text
    items = srch.json()["items"]
    assert items and items[0]["page"] == 1
    for tricky_q in ("x y", "Q 3", "(", "!!!", "日本 語", "100%_test\\"):
        r_tricky = core.post(f"{s}/v1/tasks/{tid}/room-files/search", json={"query": tricky_q, "k": 5})
        assert r_tricky.status_code == 200, f"failed on {tricky_q!r}: {r_tricky.text}"
    cite = client.get(
        "/api/citations",
        params={"server": "room_files", "object_ref": items[0]["id"], "task_id": tid},
        headers=as_user("ben"),
    )
    assert cite.status_code == 200, cite.text
    assert cite.json()["evidence"]["page"] == 1
    assert any(a["artifact_id"] == pdf_art["artifact_id"] for a in cite.json()["related_artifacts"])

    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws:
        _ = ws.receive_json()
        for ev in (
            {
                "kind": "activity",
                "seq": 1,
                "tool": "room_files.search",
                "label": "Search uploaded room files",
                "status": "running",
            },
            {
                "kind": "token",
                "seq": 2,
                "text": "Northwind EBITDA is $215M",
                "delta": "Northwind EBITDA is $215M",
            },
            {"kind": "token", "seq": 2, "delta": "Northwind EBITDA is $215M"},
        ):
            core.post(f"{s}/v1/tasks/{tid}/stream", json=ev).raise_for_status()
        saw_activity = saw_token = False
        for _ in range(8):
            st = ws.receive_json().get("stream")
            if st and st.get("kind") == "activity" and st.get("tool") == "room_files.search":
                saw_activity = True
            if st and st.get("kind") == "token" and st.get("text") == "Northwind EBITDA is $215M":
                saw_token = True
            if saw_activity and saw_token:
                break
        assert saw_activity and saw_token

    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")
    ).raise_for_status()
    assert (
        client.get(
            f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_user("chloe")
        ).status_code
        == 404
    )
    t2 = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Search files"}, headers=as_user("chloe")
    ).json()["task_id"]
    srch2 = core.post(f"{s}/v1/tasks/{t2}/room-files/search", json={"query": "Covenant EBITDA", "k": 5})
    assert srch2.status_code == 200 and srch2.json()["items"] == []
    assert core.get(f"{s}/v1/artifacts/{pdf_art['artifact_id']}", params={"task_id": t2}).status_code == 404


def test_presence_typing_pinned_memory_skills_and_diff_viewer(client, stack):
    """End-to-end edge test for live presence/typing, pinned room context, skills & templates, and file diff."""
    room = create_room(client, "ana", "Collab Diff Desk", ["ben"])

    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws_ben:
        first_ben = ws_ben.receive_json()
        assert "messages" in first_ben and "memories" in first_ben
        with client.websocket_connect(f"/api/spaces/{room}/live?as=ana") as ws_ana_1:
            _ = ws_ana_1.receive_json()
            with client.websocket_connect(f"/api/spaces/{room}/live?as=ana") as ws_ana_2:
                _ = ws_ana_2.receive_json()
            ws_ana_1.send_json({"type": "typing", "typing": True})
            saw_ana_online = saw_ana_typing = False
            for _ in range(12):
                frame = ws_ben.receive_json()
                if any(v.get("principal_id") == "ana" for v in frame.get("presence", [])):
                    saw_ana_online = True
                if any(v.get("principal_id") == "ana" for v in frame.get("typing", [])):
                    saw_ana_typing = True
                if saw_ana_online and saw_ana_typing:
                    break
            assert saw_ana_online and saw_ana_typing

    t_for_pin = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Pin task check"}, headers=as_user("ana")
    ).json()["task_id"]
    pin = client.post(
        f"/api/spaces/{room}/memories",
        json={"title": "Base Case", "body": "Terminal multiple is 8.5x EV/EBITDA", "task_id": t_for_pin},
        headers=as_user("ana"),
    )
    assert pin.status_code == 201, pin.text
    mem_id = pin.json()["memory_id"]
    assert any(
        m["memory_id"] == mem_id
        for m in client.get(f"/api/spaces/{room}/memories", headers=as_user("ben")).json()
    )
    assert client.get(f"/api/spaces/{room}/memories", headers=as_user("chloe")).status_code == 404
    assert client.delete(f"/api/spaces/{room}/memories/{mem_id}", headers=as_user("ben")).status_code == 403

    sk_list = client.get("/api/skills", params={"space_id": room}, headers=as_user("ana")).json()
    assert {"ic-memo", "covenant-check", "comp-table", "red-flag-scan"} <= {s["slug"] for s in sk_list}

    p_sk = client.post(
        "/api/skills",
        json={
            "slug": "edge-private-check",
            "scope": "personal",
            "kind": "skill",
            "name": "Edge Private Check",
            "instructions": "Run custom check for {{issuer}}",
            "parameters": [{"name": "issuer", "label": "Issuer", "required": True}],
        },
        headers=as_user("ana"),
    )
    assert p_sk.status_code == 201, p_sk.text
    p_id = p_sk.json()["skill_id"]
    assert "edge-private-check" not in {
        s["slug"] for s in client.get("/api/skills", headers=as_user("frank")).json()
    }
    assert client.delete(f"/api/skills/{p_id}", headers=as_user("frank")).status_code == 404

    assert (
        client.post(
            f"/api/skills/{p_id}/run",
            json={"space_id": room, "values": {"issuer": "Northwind"}},
            headers=as_user("ana"),
        ).status_code
        == 403
    )
    run_sk = client.post(
        f"/api/skills/{p_id}/run",
        json={"space_id": "personal_ana", "values": {"issuer": "Northwind"}},
        headers=as_user("ana"),
    )
    assert run_sk.status_code == 201, run_sk.text
    assert run_sk.json()["skill_slug"] == "edge-private-check"
    p_msgs = client.get("/api/spaces/personal_ana/messages", headers=as_user("ana")).json()
    task_msg = next(m for m in p_msgs if m.get("task_id") == run_sk.json()["task_id"] and m["kind"] == "task")
    assert "Run custom check for Northwind" in task_msg["body"].get("rendered_prompt", "")
    resolved = client.post(
        "/api/spaces/personal_ana/skills/resolve", json={"slug": "edge-private-check"}, headers=as_user("ana")
    )
    assert resolved.status_code == 200 and resolved.json()["skill_id"] == p_id
    assert client.delete(f"/api/skills/{p_id}", headers=as_user("ana")).status_code == 200

    u1 = _upload(
        client,
        room,
        "memo_v1.md",
        b"# Credit Memo\n- EBITDA: $100M\n- Leverage: 4.0x\n",
        mime="text/markdown",
    ).json()["artifact_id"]
    u2 = _upload(
        client,
        room,
        "memo_v2.md",
        b"# Credit Memo\n- EBITDA: $120M\n- Leverage: 3.5x\n- Liquidity improved\n",
        "ben",
        mime="text/markdown",
    ).json()["artifact_id"]

    assert (
        client.get(
            f"/api/spaces/{room}/diff/files",
            params={"left_id": "../bad", "right_id": u2},
            headers=as_user("ben"),
        ).status_code
        == 400
    )
    diff = client.get(
        f"/api/spaces/{room}/diff/files", params={"left_id": u1, "right_id": u2}, headers=as_user("ben")
    )
    assert diff.status_code == 200, diff.text
    d = diff.json()
    assert d["identical"] is False and d["hunks"] and d["stats"]["changed"] >= 1
    by_m = {x["metric"]: x for x in d["metric_diff"]["numeric_deltas"]}
    assert any("ebitda" in k for k in by_m)
    assert (
        by_m["leverage (x)"]["before"] == 4.0
        and by_m["leverage (x)"]["after"] == 3.5
        and by_m["leverage (x)"]["pct_change"] == 12.5
    )

    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")
    ).raise_for_status()
    assert client.get(f"/api/spaces/{room}/memories", headers=as_user("chloe")).json() == []
    assert (
        client.get(
            f"/api/spaces/{room}/diff/files", params={"left_id": u1, "right_id": u2}, headers=as_user("chloe")
        ).status_code
        == 404
    )
    assert client.delete(f"/api/spaces/{room}/memories/{mem_id}", headers=as_user("ana")).status_code == 200


def test_upload_truncation_raw_sha_and_edge_limits(client, room, monkeypatch):
    """Pass2-H3, M19 & LOW: CSV/text uploads record raw_sha256 + truncated flags so differing rows past the row cap
    NEVER show as identical; RunIn accepts 12k prompts for skill 'Ask in room'; bridge webhook caps body at 256 KB."""
    from edge_api.uploads import csv_text

    monkeypatch.setattr(csv_text, "MAX_CSV_ROWS", 300)
    common = "row,value\n" + "".join(f"{i},same\n" for i in range(1, 305))
    f1 = _upload(client, room, "big_v1.csv", (common + "306,4.0x\n").encode(), mime="text/csv")
    f2 = _upload(client, room, "big_v2.csv", (common + "306,6.5x\n").encode(), mime="text/csv")
    assert f1.status_code == 201 and f2.status_code == 201
    assert f1.json()["meta"]["truncated"] is True
    assert f1.json()["meta"]["raw_sha256"] != f2.json()["meta"]["raw_sha256"]
    diff = client.get(
        f"/api/spaces/{room}/diff/files",
        params={"left_id": f1.json()["artifact_id"], "right_id": f2.json()["artifact_id"]},
        headers=as_user("ana"),
    )
    assert diff.status_code == 200 and diff.json()["identical"] is False and diff.json()["truncated"] is True

    long_prompt = "P" * 4200 + " END_OF_LONG_PROMPT"
    long_run = client.post(f"/api/spaces/{room}/runs", json={"prompt": long_prompt}, headers=as_user("ana"))
    assert long_run.status_code == 201, long_run.text
    msgs = client.get(f"/api/spaces/{room}/messages", headers=as_user("ana")).json()
    long_msg = next(m for m in msgs if m.get("task_id") == long_run.json()["task_id"] and m["kind"] == "task")
    assert long_msg["body"]["prompt"] == long_prompt

    oversized = client.post(
        "/api/bridges/teams/webhook",
        content=b"{" + b"a" * 300_000 + b"}",
        headers={
            "Content-Type": "application/json",
            "X-Conclave-Bridge-Signature": "deadbeef",
            "X-Conclave-Bridge-Timestamp": "1700000000",
        },
    )
    assert oversized.status_code == 413
