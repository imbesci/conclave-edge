"""Edge BFF end-to-end tests for Autonomous Memory governance, pre-flight inspector,
live sharing, 4-eyes / division change requests, and WebSocket memories_sig change detection."""

from __future__ import annotations

import os

import psycopg


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _sql(q: str, *args):
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(q, args)


def test_edge_memory_governance_preflight_sharing_and_division_publish(client, stack):
    try:
        # 1. Ana creates a personal directive memory (with shared_room_opt_in=False)
        created = client.post(
            "/api/memories",
            json={
                "scope": "personal",
                "kind": "preference",
                "authority": "directive",
                "title": "Edge Personal Currency",
                "body": "Always show USD millions with 1 decimal place.",
                "keywords": ["USD", "decimals"],
                "shared_room_opt_in": False,
            },
            headers=as_("ana"),
        )
        assert created.status_code == 201, created.text
        mid = created.json()["memory_id"]

        # Invalid memory IDs rejected at edge regex boundary
        assert client.get("/api/memories/bad%20id!", headers=as_("ana")).status_code == 400

        # Zero-god-mode: Ben cannot read Ana's personal memory via Edge BFF
        assert client.get(f"/api/memories/{mid}", headers=as_("ben")).status_code == 404

        # Ana reads full detail with provenance & version history
        detail = client.get(f"/api/memories/{mid}", headers=as_("ana"))
        assert detail.status_code == 200
        assert detail.json()["version"] == 1
        assert detail.json()["evidence"]

        # 2. Pre-flight inspector via POST JSON body (M8: never sends draft prompt in URL query string!)
        rooms = client.get("/api/spaces", headers=as_("ana")).json()
        personal = next(s for s in rooms if s["kind"] == "personal")
        # GET /eligible must be rejected so prompts never travel in URLs/logs
        assert client.get(f"/api/spaces/{personal['space_id']}/memories/eligible", headers=as_("ana")).status_code in (404, 405)
        pf_pers = client.post(
            f"/api/spaces/{personal['space_id']}/memories/eligible",
            json={"prompt": "USD revenue"},
            headers=as_("ana"),
        )
        assert pf_pers.status_code == 200, pf_pers.text
        assert any(m["memory_id"] == mid for m in pf_pers.json()["always_active"])

        # Shared private room with Ben: mid excluded by default for Ana (owner sees in exclusions), invisible to Ben!
        shared_room = client.post(
            "/api/spaces",
            json={"kind": "private", "name": "Edge Memory Room", "members": ["ben"]},
            headers=as_("ana"),
        ).json()["space_id"]
        pf_ana_shared = client.post(
            f"/api/spaces/{shared_room}/memories/eligible",
            json={},
            headers=as_("ana"),
        ).json()
        assert not any(m["memory_id"] == mid for m in pf_ana_shared["always_active"])
        assert any(ex["memory_id"] == mid for ex in pf_ana_shared["exclusions"])

        pf_ben_shared = client.post(
            f"/api/spaces/{shared_room}/memories/eligible",
            json={},
            headers=as_("ben"),
        ).json()
        assert not any(ex["memory_id"] == mid for ex in pf_ben_shared["exclusions"])

        # 3. Live sharing: Ana shares mid with Ben -> Ben sees in /api/memory-shares & /api/inbox -> accepts!
        sh = client.post(
            f"/api/memories/{mid}/shares",
            json={"recipient_ids": ["ben"], "note": "Use for credit memos"},
            headers=as_("ana"),
        )
        assert sh.status_code == 201, sh.text
        share_id = sh.json()["shares"][0]["share_id"]

        ben_shares = client.get("/api/memory-shares", headers=as_("ben")).json()
        assert any(x["share_id"] == share_id for x in ben_shares["incoming"])

        acc = client.post(
            f"/api/memory-shares/{share_id}/respond",
            json={"action": "accept"},
            headers=as_("ben"),
        )
        assert acc.status_code == 200 and acc.json()["status"] == "accepted"

        # Ana edits memory to v2 -> Ben sees needs_reacceptance=True in Inbox & re-accepts!
        upd = client.patch(
            f"/api/memories/{mid}",
            json={"body": "Always show USD millions with 2 decimal places."},
            headers=as_("ana"),
        )
        assert upd.status_code == 200 and upd.json()["version"] == 2
        ben_inbox = client.get("/api/inbox", headers=as_("ben")).json()
        assert any(s["share_id"] == share_id and s["needs_reacceptance"] for s in ben_inbox.get("memory_shares_pending", []))

        reacc = client.post(
            f"/api/memory-shares/{share_id}/respond",
            json={"action": "reaccept"},
            headers=as_("ben"),
        )
        assert reacc.status_code == 200 and reacc.json()["accepted_version"] == 2

        # 4. Publish to division -> Ben (granted platform_admin) approves with SHA-256 attestation in Inbox!
        _sql(
            "insert into principal_role (principal_id, role, scope_id) values ('ben', 'platform_admin', '*') on conflict do nothing"
        )
        divs = client.get("/api/divisions", headers=as_("ana")).json()
        if divs:
            div_id = divs[0]["division_id"]
            pub = client.post(
                f"/api/memories/{mid}/publish",
                json={
                    "request_kind": "publish_division",
                    "target_division_id": div_id,
                    "target_authority": "directive",
                    "rationale": "Promote currency standard",
                },
                headers=as_("ana"),
            )
            assert pub.status_code in (200, 201), pub.text
            req = pub.json()["request"]
            dec = client.post(
                f"/api/memory-change-requests/{req['request_id']}/decide",
                json={"allow": True, "reviewed_sha256": req["snapshot_sha256"]},
                headers=as_("ben"),
            )
            assert dec.status_code == 200 and dec.json()["status"] == "applied"

        # 5. Cleanup delete works cleanly
        assert client.delete(f"/api/memories/{mid}", headers=as_("ana")).status_code == 200
    finally:
        _sql("delete from principal_role where principal_id = 'ben' and role = 'platform_admin'")


def test_messages_live_memories_sig_detects_inplace_edits():
    """Verify WebSocket memories_sig detects version/hash/authority edits (not just memory_id set)."""
    from edge_api.routes.messages_live import _memories_sig

    v1 = [{"memory_id": "mem_1", "version": 1, "body_sha256": "aaa", "authority": "data", "status": "active", "agent_visible": True}]
    v2_body = [{"memory_id": "mem_1", "version": 2, "body_sha256": "bbb", "authority": "data", "status": "active", "agent_visible": True}]
    v2_auth = [{"memory_id": "mem_1", "version": 1, "body_sha256": "aaa", "authority": "directive", "status": "active", "agent_visible": True}]
    assert _memories_sig(v1) != _memories_sig(v2_body)
    assert _memories_sig(v1) != _memories_sig(v2_auth)
