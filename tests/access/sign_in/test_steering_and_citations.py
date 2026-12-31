from __future__ import annotations

import json
import time

import httpx

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served
from tests.helpers import as_user


def test_chrome_steering_stacked_steps_grouped_citations_slider_and_idle_order(stack):
    """Headless Chrome verification of Kevin's UX overhaul:
    1. Personal sidebar renders Idle ABOVE Working with a blue unread dot (.unread-dot) on idle sessions with unseen replies.
    2. Chunked room_files citations (4 chunks of 1 file) group into 1 human-named chip with section switcher + Open file.
    3. Legacy 'Run actions.email_send' approval cards display human-readable tool wording (never raw internal tool id).
    4. Steering lives in the main chat bar (no separate steer-form under task bubble), renders greyed-out unread bubble,
       and flips to applied when live WS steer frame arrives.
    5. Live agent activities render as quiet lines (.run-trace) with expandable error logs.
    6. Artifact previewer width slider resizes the drawer and persists to localStorage.
    7. Task Detail omits internal replay/VM subtext.
    """
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_credit = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()[
        "label_id"
    ]
    core.post(
        f"{sess}/v1/principals",
        json={
            "principal_id": "ux_tester",
            "display_name": "UX Tester",
            "barrier": "public",
            "groups": ["research", "credit"],
        },
    ).raise_for_status()

    active_sid = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Active Run Session", "created_by": "ux_tester"},
    ).json()["space_id"]
    idle_sid = "personal_ux_tester"

    with Served(edge_app, "edge-ux-chrome") as edge_srv:
        up_resp = httpx.post(
            f"{edge_srv.url}/api/spaces/{idle_sid}/files",
            headers=as_user("ux_tester"),
            files={
                "file": ("Portfolio_Tracker.csv", b"issuer,ticker\nNorthwind,NWL\nHarbor,HBU\n", "text/csv")
            },
            timeout=10,
        )
        assert up_resp.status_code == 201, up_resp.text
        art_id = up_resp.json()["artifact_id"]

        t_idle = core.post(
            f"{sess}/v1/tasks",
            json={"space_id": idle_sid, "requested_by": "ux_tester", "agent_role": "lead"},
        ).json()["task_id"]
        core.post(
            f"{sess}/v1/tasks/{t_idle}/reads",
            json={
                "server": "room_files",
                "items": [
                    {
                        "label_id": lbl_credit,
                        "object_ref": f"{art_id}#{i}",
                        "evidence": {
                            "kind": "passage",
                            "title": "Portfolio_Tracker.csv",
                            "text": f"Chunk {i} data",
                        },
                    }
                    for i in range(4)
                ],
            },
        ).raise_for_status()
        core.post(
            f"{sess}/v1/tasks/{t_idle}/deliver",
            json={"body": {"text": "Reviewed all 4 sections of the tracker."}},
        ).raise_for_status()
        core.post(
            f"{sess}/v1/spaces/{idle_sid}/messages",
            json={
                "author": "agent:lead",
                "kind": "approval",
                "body": {
                    "approval_id": "apr_ux_legacy",
                    "action": "Run actions.email_send",
                    "tool": "actions.email_send",
                    "to": ["ben"],
                    "subject": "Quarterly Summary",
                    "preview": "Attached summary.",
                    "approver": "ux_tester",
                },
            },
        ).raise_for_status()

        t_run = core.post(
            f"{sess}/v1/tasks",
            json={"space_id": active_sid, "requested_by": "ux_tester", "agent_role": "lead"},
        ).json()["task_id"]
        core.post(
            f"{sess}/v1/spaces/{active_sid}/messages",
            json={
                "author": "ux_tester",
                "kind": "task",
                "task_id": t_run,
                "body": {"prompt": "Sort tickers alphabetically"},
            },
        ).raise_for_status()

        with ChromeSession(edge_srv.url, width=1480, height=860) as chrome:
            chrome.sign_in_dev("ux_tester")
            chrome.wait_for("document.querySelectorAll('.session-item').length >= 2")

            assert not chrome.eval("Boolean(document.querySelector('.nav-subsec'))")
            rows = chrome.eval(
                "Array.from(document.querySelectorAll('.session-item')).map(el => el.textContent.trim())"
            )
            assert any("Active Run Session" in r for r in rows) and any("My workspace" in r for r in rows), (
                rows
            )

            chrome.click_text(".session-item button.ri", "Active Run Session")
            chrome.wait_for(
                "(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')"
            )
            chrome.eval("localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}))")
            time.sleep(0.2)
            chrome.eval("location.reload()")
            chrome.wait_for("document.querySelectorAll('.session-item').length >= 2")
            chrome.eval(
                """(() => {
                  localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}));
                  Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Active Run Session'))?.click();
                })()"""
            )
            chrome.wait_for(
                "(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')"
            )
            t_idle2 = core.post(
                f"{sess}/v1/tasks",
                json={"space_id": idle_sid, "requested_by": "ux_tester", "agent_role": "lead"},
            ).json()["task_id"]
            core.post(
                f"{sess}/v1/tasks/{t_idle2}/deliver",
                json={"body": {"text": "Background update ready for review."}},
            ).raise_for_status()
            chrome.wait_for(
                """(() => {
                  const btn = Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('My workspace'));
                  return Boolean(btn && btn.querySelector('.unread-dot'));
                })()""",
                desc="blue .unread-dot on idle session with background reply",
            )

            assert not chrome.eval("Boolean(document.querySelector('form.steer-form'))"), (
                "Separate steer-form under task bubble must be removed"
            )
            core.post(
                f"{sess}/v1/tasks/{t_run}/stream",
                json={
                    "kind": "thinking",
                    "delta": "**Checking** *covenant headroom*:\n- Verify leverage ratio\n- Sort tickers",
                },
            ).raise_for_status()
            core.post(
                f"{sess}/v1/tasks/{t_run}/stream",
                json={
                    "kind": "activity",
                    "step_id": "st_err_1",
                    "tool": "sandbox.office_mutate",
                    "label": "Edit Office document",
                    "role": "analyst",
                    "status": "failed",
                    "args_preview": "path=Portfolio_Tracker.csv · ops=[sort_rows]",
                    "error": "office mutate failed: unsupported op",
                },
            ).raise_for_status()
            chrome.wait_for("Boolean(document.querySelector('.task-run .reasoning-panel'))")
            assert not chrome.eval("Boolean(document.querySelector('.task-run .activity-rail'))")
            chrome.click(".task-run .reasoning-panel button[aria-expanded]")
            time.sleep(0.2)
            thinking_md_ok = chrome.eval(
                """(() => {
                  const box = document.querySelector('.task-run .reasoning-body');
                  return Boolean(
                    box &&
                    box.querySelector('strong')?.textContent === 'Checking' &&
                    box.querySelector('em')?.textContent === 'covenant headroom' &&
                    box.querySelectorAll('li').length >= 2
                  );
                })()"""
            )
            assert thinking_md_ok is True, "Streaming reasoning state did not render as Markdown!"
            chrome.click_text(".task-run button", "Inspect 1 tool call")
            chrome.wait_for(
                "Boolean(document.querySelector('.task-run .run-trace button[aria-expanded=\"false\"]'))"
            )
            assert "Failed" in chrome.eval("document.querySelector('.task-run .run-trace')?.innerText || ''")
            assert not chrome.eval(
                "Boolean(document.querySelector('.task-run .run-trace .ui-tool__sections'))"
            )
            chrome.eval(
                "document.querySelector('.task-run .run-trace button[aria-expanded=\"false\"]')?.click(); true"
            )
            chrome.wait_for(
                "(document.querySelector('.task-run .run-trace .ui-tool__sections')?.innerText || '').includes('unsupported op')"
            )

            chrome.wait_for(
                "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] .steer-mode-switch'))"
            )
            assert chrome.eval(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Stop running agent"]\'))'
            )
            steers_before = len(stack["agents_seen"]["steer_records"])
            chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Also remove row borders")
            chrome.wait_for(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\'))'
            )
            chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
            chrome.wait_for("Boolean(document.querySelector('.steer-bubble.unread'))")
            assert chrome.eval(
                "(document.querySelector('.steer-bubble.unread')?.textContent || '').includes('Also remove row borders')"
            )
            chrome.wait_until(
                lambda: len(stack["agents_seen"]["steer_records"]) > steers_before, msg="steer_records"
            )
            steer_id = stack["agents_seen"]["steer_records"][-1]["steerId"]
            core.post(
                f"{sess}/v1/tasks/{t_run}/stream",
                json={
                    "kind": "steer",
                    "steer_id": steer_id,
                    "author": "ux_tester",
                    "text": "Also remove row borders",
                    "applied": True,
                },
            ).raise_for_status()
            chrome.wait_for("Boolean(document.querySelector('.steer-bubble.applied'))")

            assert chrome.eval("window.location.pathname") == f"/spaces/{active_sid}"
            chrome.click_text(".task-run button", "Run details", exact=True)
            chrome.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-task-detail\"] h1'))")
            assert chrome.eval("window.location.pathname") == f"/tasks/{t_run}"
            td_text = (
                chrome.eval(
                    'document.querySelector(\'[data-testid="conclave-task-detail"]\')?.innerText || ""'
                )
                or ""
            )
            assert "Safe to replay after a crash" not in td_text
            assert "Not replayed after a crash" not in td_text
            assert "Its own VM" not in td_text
            assert "Each step survives a worker restart" not in td_text

            chrome.eval("window.history.back()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{active_sid}')}"
                " && Boolean(document.querySelector('[data-testid=\"conclave-composer\"]'))"
            )

            chrome.eval("window.history.forward()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/tasks/{t_run}')}"
                " && Boolean(document.querySelector('[data-testid=\"conclave-task-detail\"] h1'))"
            )
            chrome.click_text('[data-testid="conclave-task-detail"] button', "Back")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{active_sid}')}"
                " && Boolean(document.querySelector('[data-testid=\"conclave-composer\"]'))"
            )

            chrome.click_text(".session-item button.ri", "My workspace")
            chrome.wait_for(
                "document.querySelector('.answer-chips .cite-more-pill')?.textContent.startsWith('Read for this answer')"
            )
            chrome.click(".answer-chips .cite-more-pill")
            chrome.wait_for(
                "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).some(b => b.textContent.includes('Portfolio_Tracker.csv'))"
            )
            assert chrome.eval("window.location.pathname") == f"/spaces/{idle_sid}"
            chips = chrome.eval(
                "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).map(b => b.textContent.trim())"
            )
            tracker_chips = [c for c in chips if "Portfolio_Tracker.csv" in c]
            assert tracker_chips == ["Portfolio_Tracker.csv"], f"Expected 1 grouped chip, got: {chips}"
            assert not any(art_id in c for c in chips), f"Raw artifact ID leaked into citation chips: {chips}"

            appr_text = (
                chrome.eval(
                    'document.querySelector(\'[data-testid="conclave-approval-card"]\')?.innerText || ""'
                )
                or ""
            )
            assert 'Run tool "Email Send"' in appr_text, (
                f"Expected humanized approval title, got: {appr_text!r}"
            )
            assert "actions.email_send" not in appr_text, (
                f"Raw tool id leaked on approval card: {appr_text!r}"
            )

            chrome.click_text(".answer-chips button.cite-src", "Portfolio_Tracker.csv")
            chrome.wait_for(
                "Boolean(document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .aside-resizer'))"
            )
            w0 = chrome.eval(
                "Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)"
            )
            chrome.eval(
                "document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .aside-resizer')"
                ".dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}))"
            )
            time.sleep(0.15)
            w = chrome.eval(
                "Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)"
            )
            assert abs(w - w0 - 20) <= 1, f"Expected the drawer to grow 20px from {w0}px, got {w}px"
            assert chrome.eval("localStorage.getItem('conclave.artifactWidth')") == str(w)
            assert chrome.eval("window.location.pathname") == f"/spaces/{idle_sid}/artifacts/{art_id}"

            chrome.eval("window.history.back()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{idle_sid}')}"
                " && !document.querySelector('[data-testid=\"conclave-artifact-drawer\"]')"
            )

            sec_headers = chrome.eval(
                "Array.from(document.querySelectorAll('nav.nav .nav-sec-title')).map(el => el.textContent.trim())"
            )
            assert "Spaces" in sec_headers and "Private rooms" not in sec_headers, (
                f"Unexpected sidebar sections: {sec_headers}"
            )

            chrome.click_text(".session-item button.ri", "Active Run Session")
            chrome.wait_for(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Stop running agent"]\'))',
                desc="Send button becomes Stop button while agent is in flight",
            )
            cancelled_before = len(stack["agents_seen"]["cancelled"])
            chrome.click('[data-testid="conclave-composer"] button[aria-label="Stop running agent"]')
            chrome.wait_until(
                lambda: len(stack["agents_seen"]["cancelled"]) > cancelled_before,
                msg="composer Stop button cancels active run",
            )
            assert t_run in stack["agents_seen"]["cancelled"], (
                "Clicking composer Stop button did not cancel the active run"
            )
