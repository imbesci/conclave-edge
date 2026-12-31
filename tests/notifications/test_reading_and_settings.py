from __future__ import annotations

import json
import uuid

from cryptography.hazmat.primitives.asymmetric import ec

from tests.notifications.helpers import _env, _run_job_until_drained, as_


def _drain_core_events() -> None:
    _run_job_until_drained("notification-events")


def test_room_read_state_respects_membership_epochs_labels_and_mute(client, stack):
    core, policy = stack["core"], stack["policy"]
    _drain_core_events()

    room = client.post("/api/spaces", json={"name": "Notify Room", "members": ["ben"]}, headers=as_("ana"))
    assert room.status_code == 201, room.text
    sid = room.json()["space_id"]

    assert client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("chloe")).status_code == 404

    assert client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("ben")).status_code == 200
    msg = client.post(
        f"/api/spaces/{sid}/messages", json={"text": "@ben please review Q4"}, headers=as_("ana")
    )
    assert msg.status_code == 201
    mid = msg.json()["message_id"]
    _drain_core_events()

    deal_label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["deal-falcon"]}).json()["label_id"]
    from session_svc.app import db

    with db.tx() as conn:
        conn.execute(
            """insert into message (message_id, space_id, epoch, author, kind, body, label_ids)
               select %s, space_id, current_epoch, 'ana', 'chat', %s::jsonb, %s
               from space where space_id = %s""",
            (f"msg_{uuid.uuid4().hex[:12]}", json.dumps({"text": "@ben hidden deal"}), [deal_label], sid),
        )
    _drain_core_events()

    unread_ben = client.get("/api/unread", headers=as_("ben")).json()
    rm_ben = next(r for r in unread_ben["rooms"] if r["space_id"] == sid)
    assert rm_ben["unread"] == 1
    assert rm_ben["mentions"] == 1

    ntfs = client.get("/api/notifications", params={"unread": "true"}, headers=as_("ben")).json()
    mention_rows = [n for n in ntfs["items"] if n["space_id"] == sid and n["kind"] == "mention"]
    assert len(mention_rows) == 1
    assert "please review Q4" in mention_rows[0]["body"]

    muted = client.post(f"/api/spaces/{sid}/read-state", json={"muted": True}, headers=as_("ben")).json()
    assert muted["muted"] is True and muted["mentions"] == 1

    read_res = client.post(
        f"/api/spaces/{sid}/read-state", json={"message_id": mid}, headers=as_("ben")
    ).json()
    assert read_res["unread"] == 0 and read_res["mentions"] == 0

    mu = client.post(f"/api/spaces/{sid}/read-state", json={"unread": True}, headers=as_("ben")).json()
    assert mu["marked_unread"] is True

    assert (
        client.post(
            f"/api/spaces/{sid}/members", json={"principal_id": "chloe"}, headers=as_("ana")
        ).status_code
        == 200
    )
    unread_chloe = client.get("/api/unread", headers=as_("chloe")).json()
    assert not any(r["space_id"] == sid and r["unread"] > 0 for r in unread_chloe["rooms"])


def test_notification_actions_brief_settings_push_unsubscribe_and_admin(client, stack):
    core, sess = stack["core"], stack["session"]

    with _env({"CONCLAVE_VAPID_PRIVATE_KEY": None, "CONCLAVE_VAPID_SUBJECT": None}):
        s0 = client.get("/api/notification-settings", headers=as_("ben")).json()
        assert s0["push_key"] is None
        assert all(c["id"] != "push" for c in s0["channels"])

    saved = client.put(
        "/api/notification-settings",
        json={
            "time_zone": "America/New_York",
            "only_if_unset": True,
            "quiet_enabled": True,
            "quiet_start": "20:00",
            "quiet_end": "07:30",
            "urgent_in_quiet": True,
            "brief_enabled": True,
            "brief_time": "08:15",
            "brief_days": [1, 2, 3, 4, 5],
            "brief_when_empty": "short",
        },
        headers=as_("ben"),
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["time_zone"] == "America/New_York"
    assert saved.json()["brief_enabled"] is True

    s2 = client.put(
        "/api/notification-settings",
        json={"time_zone": "Europe/London", "only_if_unset": True},
        headers=as_("ben"),
    ).json()
    assert s2["time_zone"] == "America/New_York"

    priv_key = ec.generate_private_key(ec.SECP256R1())
    import base64

    vapid_priv = (
        base64.urlsafe_b64encode(priv_key.private_numbers().private_value.to_bytes(32, "big"))
        .rstrip(b"=")
        .decode()
    )
    dev_key = ec.generate_private_key(ec.SECP256R1())
    from cryptography.hazmat.primitives import serialization

    p256dh = (
        base64.urlsafe_b64encode(
            dev_key.public_key().public_bytes(
                serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
            )
        )
        .rstrip(b"=")
        .decode()
    )
    auth_b64 = base64.urlsafe_b64encode(b"0123456789abcdef").rstrip(b"=").decode()
    with _env(
        {
            "CONCLAVE_VAPID_PRIVATE_KEY": vapid_priv,
            "CONCLAVE_VAPID_SUBJECT": "mailto:it@firm.example",
        }
    ):
        sp = client.get("/api/notification-settings", headers=as_("ben")).json()
        assert sp["push_key"] is not None
        sub = client.post(
            "/api/push-subscriptions",
            json={
                "endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1",
                "p256dh": p256dh,
                "auth": auth_b64,
                "device": "Chrome",
            },
            headers=as_("ben"),
        )
        assert sub.status_code == 201, sub.text
        rem = client.post(
            "/api/push-subscriptions/remove",
            json={"endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1"},
            headers=as_("ben"),
        )
        assert rem.status_code == 200 and rem.json()["removed"] == 1

    brief = client.get("/api/morning-brief", headers=as_("ben"))
    assert brief.status_code == 200 and "headline" in brief.json() and "sections" in brief.json()

    room = client.post(
        "/api/spaces", json={"name": "Settle Room", "members": ["ben"]}, headers=as_("ana")
    ).json()
    run = client.post(
        f"/api/spaces/{room['space_id']}/runs",
        json={"prompt": "Send email"},
        headers=as_("ana"),
    ).json()
    apr = core.post(
        f"{sess}/v1/approvals",
        json={
            "task_id": run["task_id"],
            "tool": "actions.email_send",
            "args_digest": "d-edge-settle-1",
            "summary": {"action": "Send email", "to": ["c@example.com"], "subject": "Hi"},
        },
    ).json()["approval_id"]
    _drain_core_events()
    assert client.post(f"/api/approvals/{apr}", json={"allow": True}, headers=as_("ana")).status_code == 200
    assert (
        client.post(
            "/api/notifications/mark", json={"approval_id": apr, "action": "read"}, headers=as_("ana")
        ).status_code
        == 200
    )
    ntfs_ana = client.get("/api/notifications", headers=as_("ana")).json()["items"]
    waiting = next(n for n in ntfs_ana if n["link"] == f"/inbox/{apr}" and n["kind"] == "approval.waiting")
    assert waiting["read"] is True and "Approved" in waiting["settled"]

    from session_svc.app import db
    from session_svc.notifications.delivery.composing import unsubscribe_link

    with _env({"CONCLAVE_PUBLIC_URL": "https://conclave.firm.example"}), db.tx() as conn:
        link = unsubscribe_link(conn, "ben", "brief")
    tok = link.split("t=")[1]
    client.put(
        "/api/notification-settings",
        json={"brief_enabled": True, "brief_channels": ["email"]},
        headers=as_("ben"),
    )
    get_page = client.get(f"/api/notifications/unsubscribe?t={tok}")
    assert get_page.status_code == 200 and "<form" in get_page.text
    assert "email" in client.get("/api/notification-settings", headers=as_("ben")).json()["brief_channels"]
    post_res = client.post(
        f"/api/notifications/unsubscribe?t={tok}",
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
    )
    assert post_res.status_code == 200 and post_res.json() == {"what": "brief"}
    assert (
        "email" not in client.get("/api/notification-settings", headers=as_("ben")).json()["brief_channels"]
    )

    assert client.get("/api/notification-channels", headers=as_("ben")).status_code == 403
    comp_get = client.get("/api/notification-channels", headers=as_("elena"))
    assert comp_get.status_code == 200 and comp_get.json()["can_edit"] is False
    assert (
        client.patch(
            "/api/notification-channels/email", json={"enabled": False}, headers=as_("elena")
        ).status_code
        == 403
    )
    plat_get = client.get("/api/notification-channels", headers=as_("frank"))
    assert plat_get.status_code == 200 and plat_get.json()["can_edit"] is True
    patched = client.patch(
        "/api/notification-channels/email", json={"allow_body": True}, headers=as_("frank")
    )
    assert patched.status_code == 200
    assert next(c for c in patched.json()["channels"] if c["channel"] == "email")["allow_body"] is True
    client.patch("/api/notification-channels/email", json={"allow_body": False}, headers=as_("frank"))
