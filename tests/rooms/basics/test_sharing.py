from __future__ import annotations

from tests.helpers import as_user
from tests.rooms.basics.helpers import _deliver_labeled, _intern_label


def test_share_to_room_threads_steer_details_and_inbox(client, stack, room):
    falcon = _intern_label(stack, all_of=["deal-falcon"])
    research = _intern_label(stack, any_of=["research"])

    m_secret = _deliver_labeled(
        stack, "personal_ana", "ana", falcon, "deal-falcon-val", "Falcon valuation", prompt="Falcon?"
    )
    blocked = client.post(
        f"/api/messages/{m_secret}/share", json={"target_space_id": room}, headers=as_user("ana")
    )
    assert blocked.status_code == 403 and blocked.json()["detail"]["error"] == "share_blocked"

    m_ok = _deliver_labeled(stack, "personal_ana", "ana", research, "note-rates", "Rates outlook")
    assert (
        client.post(
            f"/api/messages/{m_ok}/share", json={"target_space_id": room}, headers=as_user("ana")
        ).status_code
        == 200
    )

    run_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Stress test"}, headers=as_user("ben")
    ).json()["task_id"]
    assert (
        client.post(
            f"/api/runs/{run_id}/steer", json={"text": "also include Q3"}, headers=as_user("ana")
        ).status_code
        == 202
    )
    assert stack["agents_seen"]["steers"][-1] == (run_id, {"author": "ana", "text": "also include Q3"})
    details = client.get(f"/api/runs/{run_id}/details", headers=as_user("ana")).json()
    assert details["task"]["task_id"] == run_id and details["prompt"] == "Stress test"

    assert client.post("/api/spaces/div-credit/join", headers=as_user("ben")).status_code == 200
    root_msg = client.post(
        "/api/spaces/div-credit/messages", json={"text": "Ben, check regional banks"}, headers=as_user("ana")
    ).json()["message_id"]
    assert (
        client.post(
            "/api/spaces/div-credit/messages",
            json={"text": "On it", "thread_root_id": root_msg},
            headers=as_user("ben"),
        ).status_code
        == 201
    )
    replies = client.get(
        f"/api/spaces/div-credit/messages?thread_root_id={root_msg}", headers=as_user("ben")
    ).json()
    assert len(replies) == 1 and replies[0]["body"]["text"] == "On it"
    inbox = client.get("/api/inbox", headers=as_user("ben")).json()
    assert {"approvals", "finished", "mentions"} <= set(inbox)
