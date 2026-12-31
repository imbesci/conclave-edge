from __future__ import annotations

import os
import time
from pathlib import Path

from tests.browser_driver import ChromeSession, require_chrome
from tests.helpers import as_user, create_room
from tests.verification.helpers import (
    _add_doc_read,
    _ensure_checker,
    _flawed_pnl_xlsx,
    _free_label,
    _run_core_jobs,
    _settle_checker_launches,
)


def test_chrome_verification_ui_light_dark_and_mobile(client, stack):
    """Drives the built web app in headless Chrome across answer verification, in-text claim marks,
    pre-send approval gating, Excel formula checks, and the Model quality admin tab (light, dark, 390px)."""
    from edge_api.app import app as edge_app
    from session_svc.approvals.policy_matching import _args_digest

    from tests.conftest import Served

    require_chrome()

    core, session = stack["core"], stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)
    _run_core_jobs("verify-new-answers", "launch-outcomes")

    space_id = create_room(client, "ana", "Northwind Credit Desk", ["ben", "frank"])
    client.put(
        f"/api/spaces/{space_id}/verification-setting", headers=as_user("ana"), json={"mode": "required"}
    ).raise_for_status()

    up = client.post(
        f"/api/spaces/{space_id}/files",
        headers=as_user("ben"),
        files={
            "file": (
                "Northwind_Model.xlsx",
                _flawed_pnl_xlsx(280, incomplete_sum=True),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 201

    model_usage = {
        "total_tokens": 1850,
        "latency_ms": 2400,
        "models": {"anthropic/claude-sonnet-4.5": {"total_tokens": 1850}},
    }
    first_mid = None
    for idx, who in enumerate(("ana", "ben", "frank", "ana", "ben", "frank")):
        t_id = core.post(
            f"{session}/v1/tasks",
            json={"space_id": space_id, "requested_by": who, "agent_role": "lead"},
        ).json()["task_id"]
        _add_doc_read(
            stack,
            t_id,
            free_label,
            "doc-nw-ui",
            "Northwind Q4 Credit Review",
            "Northwind net leverage is 4.1x against a 3.5x target. Covenant headroom is 18%.",
        )
        body_text = (
            "Net leverage is 4.1x. Cash on hand was $9 million."
            if idx == 5
            else "Net leverage is 4.1x. Covenant headroom is 18%."
        )
        m = core.post(
            f"{session}/v1/tasks/{t_id}/deliver",
            json={"body": {"text": body_text}, "usage": model_usage},
        ).json()
        if idx == 5:
            first_mid = m["message_id"]

    for _ in range(30):
        _run_core_jobs("verify-new-answers", "verify-run")
        st = client.get(f"/api/messages/{first_mid}/verification", headers=as_user("ana")).json()
        if st["status"] in ("checking", "done"):
            break
        time.sleep(0.1)

    _settle_checker_launches(
        stack,
        [{"n": 2, "verdict": "not_supported", "reason": "No source mentions cash on hand."}],
    )
    _run_core_jobs("launch-outcomes")

    t_em = core.post(
        f"{session}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    _add_doc_read(
        stack, t_em, free_label, "doc-nw-ui", "Northwind Q4 Credit Review", "Northwind net leverage is 4.1x."
    )
    email_args = {
        "to": ["desk@example.com"],
        "subject": "Northwind update",
        "body": "Net leverage is 4.1x. Cash is $9 million.",
    }
    apr = core.post(
        f"{session}/v1/approvals",
        json={
            "task_id": t_em,
            "tool": "actions.email_send",
            "args_digest": _args_digest(email_args),
            "summary": {"action": "Send email", **email_args},
        },
    ).json()
    _run_core_jobs("verify-run")
    _settle_checker_launches(
        stack,
        [{"n": 2, "verdict": "not_supported", "reason": "Cash figure is not in the credit review."}],
    )
    _run_core_jobs("launch-outcomes")
    assert (
        client.get(f"/api/send-checks/approval/{apr['approval_id']}", headers=as_user("ana")).json()["state"]
        == "needs_look"
    )

    shot_env = os.environ.get("CONCLAVE_VERIF_SHOTS")
    shot_dir = Path(shot_env) if shot_env else None

    with (
        Served(edge_app, "edge-verif-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/spaces/{space_id}", width=1280, height=840) as chrome,
    ):

        def shot(name: str) -> None:
            chrome.screenshot(shot_dir / name if shot_dir else None)

        chrome.sign_in_dev("ana")
        chrome.wait_for("Boolean(document.querySelector('nav.nav'))")
        chrome.wait_for(
            "[...document.querySelectorAll('nav.nav button.ri')].some((b) => b.textContent.includes('Northwind Credit Desk'))",
            desc="the room in the sidebar",
        )
        chrome.click_text("nav.nav button.ri", "Northwind Credit Desk")

        chrome.wait_for(
            """Boolean(
              document.querySelector('mark.verif-claim-mark') &&
              document.querySelector('[data-testid="conclave-room-verification-setting"]') &&
              document.querySelector('[data-testid="conclave-send-check-approval"]')
            )""",
            desc="verification strip, room setting, and send-check card",
        )
        assert chrome.eval("Boolean(document.querySelector('mark.verif-claim-mark'))"), (
            "unsupported claim should be marked in answer text"
        )
        assert chrome.eval("document.body.innerText.includes('1 of 2 verified, 1 needs a look')"), (
            "score label should appear"
        )
        assert chrome.eval(
            "Boolean(document.querySelector('[data-testid=\"conclave-approval-card\"] button[disabled]'))"
        ), "Approve button must be disabled while send-check fails"

        chrome.click("mark.verif-claim-mark")
        chrome.wait_for("Boolean(document.querySelector('.verif-panel .verif-claim-row'))")
        chrome.click_text(".verif-panel button", "Verified")
        chrome.wait_for("Boolean(document.querySelector('.verif-panel .proof-claim-item.is-pass'))")
        chrome.click(".verif-panel .proof-claim-item.is-pass")
        chrome.wait_for("Boolean(document.querySelector('.verif-panel .evidence-link'))")
        assert chrome.eval("Boolean(document.querySelector('.verif-panel .evidence-link'))")
        shot("01-space-light.png")

        chrome.click('[data-testid="conclave-proof-drawer"] button[aria-label="Close proof panel"]')
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.aside-file-main')).some(b => b.textContent.includes('Northwind_Model.xlsx'))"
        )

        chrome.eval(
            'document.querySelector(\'[data-testid="conclave-approval-card"]\')?.scrollIntoView({ block: "center" })'
        )
        time.sleep(0.2)
        shot("01b-send-gate-light.png")

        chrome.click_text(".aside-file-main", "Northwind_Model.xlsx")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')).some(b => b.textContent.trim() === 'Formula check')"
        )
        chrome.click_text('[data-testid="conclave-artifact-drawer"] button', "Formula check", exact=True)
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"conclave-workbook-check\"] .verif-cell-tag'))"
        )
        assert chrome.eval(
            "document.querySelector('[data-testid=\"conclave-workbook-check\"]')?.innerText.includes('C14 is a typed number')"
        )
        shot("02-workbook-light.png")

        chrome.click('button[aria-label="Toggle theme"]')
        time.sleep(0.25)
        shot("03-workbook-dark.png")
        chrome.click('button[aria-label="Close artifact drawer"]')
        time.sleep(0.25)
        shot("04-space-dark.png")

        chrome.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.35)
        assert chrome.eval("window.innerWidth") == 390
        overflow = chrome.overflow_px()
        assert overflow <= 2, f"horizontal overflow on 390px space view: {overflow}px"
        shot("05-space-mobile-dark.png")

        chrome.set_viewport(1280, 840, mobile=False, scale=2)
        time.sleep(0.2)
        chrome.click('button[aria-label="Toggle theme"]')
        chrome.click('button[aria-label="Sign out"]')
        chrome.sign_in_dev("frank")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
        )
        chrome.click_text("nav.nav button.ri", "Admin config")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.trim() === 'Platform')"
        )
        chrome.click_text(".page-tab", "Platform", exact=True)
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.admin-parts button')).some(b => b.textContent.trim() === 'Model quality')"
        )
        chrome.click_text(".admin-parts button", "Model quality", exact=True)
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"conclave-model-quality-tab\"] table tbody tr'))"
        )
        assert chrome.eval(
            "document.querySelector('[data-testid=\"conclave-model-quality-tab\"]')?.innerText.includes('claude-sonnet-4.5')"
        )
        assert chrome.eval(
            "document.querySelector('[data-testid=\"conclave-model-quality-tab\"]')?.innerText.includes('Small sample')"
        )
        shot("06-model-quality-light.png")

        chrome.click('button[aria-label="Toggle theme"]')
        time.sleep(0.25)
        shot("07-model-quality-dark.png")

        chrome.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.35)
        assert chrome.eval("window.innerWidth") == 390
        mq_overflow = chrome.overflow_px()
        assert mq_overflow <= 2, f"horizontal overflow on 390px model quality view: {mq_overflow}px"
        shot("08-model-quality-mobile.png")
