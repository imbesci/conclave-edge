"""Headless Chrome end-to-end and layout verification for Scenario Calculators (light, dark, and 390px phone)."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

from session_svc import scenario_templates

from .browser_driver import ChromeSession, require_chrome
from .conftest import Served


def test_scenarios_ui_in_headless_chrome(stack):
    """Verify chat card, instant sliders, saving a case, templates directory, permission-lost state, and 390px layout."""
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess = stack["core"], stack["session"]
    # Seed a room + an agent-authored scenario with a real citation + chat message with scenario card
    room = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "private", "name": "Northwind Credit Desk", "created_by": "ana", "members": ["ben"]},
    ).json()
    space_id = room["space_id"]
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "lead", "version": 12, "tools": ["scenarios.*", "store1.*", "artifacts.*"]},
    ).raise_for_status()
    tid = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    lbl_credit = core.post(
        f"{stack['policy']}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}
    ).json()["label_id"]
    core.post(
        f"{sess}/v1/tasks/{tid}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": lbl_credit,
                    "object_ref": "exp-northwind",
                    "evidence": {
                        "kind": "sql_row",
                        "title": "Northwind Logistics",
                        "fields": {"ebitda": "85m", "debt": "340m"},
                    },
                }
            ],
        },
    ).raise_for_status()

    tpl = scenario_templates.get_template("rate-shock")
    doc = tpl["document"]
    doc["title"] = "Northwind Rate Shock"
    doc["inputs"][0]["source"] = {"server": "store1", "object_ref": "exp-northwind", "quote": "85m"}
    sc = core.post(f"{sess}/v1/tasks/{tid}/scenarios", json={"document": doc}).json()
    sc_id = sc["scenario_id"]
    core.post(
        f"{sess}/v1/tasks/{tid}/deliver",
        json={"body": {"text": "Built an interactive rate shock calculator for Northwind.", "artifacts": [sc_id]}},
    ).raise_for_status()

    shot_dir_env = os.environ.get("SCENARIO_SCREENSHOT_DIR")
    shot_dir = Path(shot_dir_env) if shot_dir_env else None

    with (
        Served(edge_app, "edge-scenarios-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/", width=1280, height=900) as chrome,
    ):
        chrome.sign_in_dev("ana", url=f"{edge_srv.url}/spaces/{space_id}", theme="light", by_storage=True)

        # 1. Room shows Scenario Chat Card with headline outputs + Open calculator button, AND Calculators in aside
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="scenario-chat-card"]\'))', timeout=12.0)
        card_text = chrome.eval('document.querySelector(\'[data-testid="scenario-chat-card"]\').innerText')
        assert "Northwind Rate Shock" in card_text and "Open calculator" in card_text
        chrome.screenshot(shot_dir / "room-card-light.png" if shot_dir else None, width=1280, height=900)

        # 2. Click "Open calculator" -> navigates to /scenarios/:id
        chrome.click_text('[data-testid="scenario-chat-card"] button', "Open calculator")
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="scenario-view"]\'))', timeout=12.0)
        assert chrome.eval("window.location.pathname").startswith("/scenarios/")

        # Capture desktop light screenshots (top + lower chart/sensitivity/working area)
        if shot_dir:
            chrome.screenshot(shot_dir / "scenario-desktop-light.png", width=1280, height=900)
            chrome.screenshot(shot_dir / "scenario-desktop-lower.png", width=1280, height=900, scroll_y=720)

        # 3. Drag/update rate_shock slider -> interest_cover KPI changes INSTANTLY
        before_cover = chrome.eval(
            'document.querySelector(\'[data-testid="scenario-output-interest_cover"]\').innerText'
        )
        chrome.set_value("#sc-in-rate_shock", "300")
        chrome.eval("document.querySelector('#sc-in-rate_shock')?.blur(); true")
        chrome.wait_for(
            f'document.querySelector(\'[data-testid="scenario-output-interest_cover"]\')?.innerText !== {json.dumps(before_cover)}',
            timeout=5.0,
            desc="interest_cover KPI update",
        )
        after_cover = chrome.eval(
            'document.querySelector(\'[data-testid="scenario-output-interest_cover"]\').innerText'
        )
        assert before_cover != after_cover, (before_cover, after_cover)
        # Personal unsaved banner appears
        page_text = chrome.eval('document.querySelector(\'[data-testid="scenario-view"]\').innerText')
        assert "private to your screen until you save" in page_text

        # Check plain-word working and sources tabs
        assert "EBITDA" in chrome.eval('document.querySelector(\'[data-testid="scenario-working"]\').innerText')
        chrome.click_text('[role="tab"]', "Sources")
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="scenario-sources"]\'))', timeout=12.0)
        src_text = chrome.eval('document.querySelector(\'[data-testid="scenario-sources"]\').innerText')
        assert "exp-northwind" in src_text and "Assumption" in src_text

        # 4. Save named case -> creates v2
        chrome.click_text("button", "Save case", exact=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-case-name'))", timeout=12.0)
        chrome.set_value("#sc-case-name", "Committee +300 bps")
        chrome.click_text('[role="dialog"] button', "Save v2")
        chrome.wait_for(
            'document.querySelector(\'[data-testid="scenario-view"]\')?.innerText.includes(\'Committee +300 bps\')',
            timeout=12.0,
        )

        # 5. Dark mode desktop screenshot
        chrome.eval(
            "document.documentElement.classList.add('dark'); localStorage.setItem('conclave.theme', 'dark'); true"
        )
        chrome.screenshot(shot_dir / "scenario-desktop-dark.png" if shot_dir else None, width=1280, height=900)

        # 6. Mobile 390px layout check: no horizontal document overflow!
        chrome.eval(
            "document.documentElement.classList.remove('dark'); localStorage.setItem('conclave.theme', 'light'); true"
        )
        chrome.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.25)
        overflow = chrome.overflow_px()
        chrome.screenshot(shot_dir / "scenario-mobile-390.png" if shot_dir else None)
        assert overflow <= 2, f"Horizontal overflow at 390px: {overflow}px"
        chrome.set_viewport(1280, 900, mobile=False)

        # 7. Calculators directory (/scenarios) shows 4 templates under Shared & official and our calculator under Room calculators
        chrome.goto(f"{edge_srv.url}/scenarios")
        chrome.wait_for(
            'document.querySelector(\'[data-testid="scenarios-directory"]\')?.dataset.loading === \'false\'',
            timeout=12.0,
        )
        chrome.click_text('[data-testid="scenarios-directory"] [role="tab"]', "Shared & official")
        chrome.wait_for(
            'document.querySelector(\'[data-testid="scenarios-directory"]\')?.innerText.includes(\'Rate shock on interest cover\')',
            timeout=12.0,
        )
        shared_text = chrome.eval('document.querySelector(\'[data-testid="scenarios-directory"]\').innerText')
        assert "Rate shock on interest cover" in shared_text
        assert "Exit multiple and IRR for a buyout" in shared_text
        assert "Covenant headroom" in shared_text
        assert "Bond price and duration" in shared_text

        chrome.click_text('[data-testid="scenarios-directory"] [role="tab"]', "Room calculators")
        chrome.wait_for(
            'document.querySelector(\'[data-testid="scenarios-directory"]\')?.innerText.includes(\'Northwind Rate Shock\')',
            timeout=12.0,
        )
        rooms_text = chrome.eval('document.querySelector(\'[data-testid="scenarios-directory"]\').innerText')
        assert "Northwind Rate Shock" in rooms_text
        chrome.screenshot(shot_dir / "scenarios-dir-light.png" if shot_dir else None, width=1280, height=900)

        # 8. Permission-lost state: sign in as Chloe (non-member) and visit scenario directly -> clean plain-English error
        chrome.eval(
            f"localStorage.setItem('conclave.user', 'chloe');"
            f"window.location.href = {json.dumps(f'{edge_srv.url}/scenarios/{sc_id}')}; true"
        )
        chrome.wait_for("document.body.innerText.includes('Calculator unavailable')", timeout=12.0)
        denied_text = chrome.eval("document.body.innerText")
        assert "Calculator unavailable" in denied_text
        for forbidden in ("epoch", "label_id", "FIDES"):
            assert forbidden.lower() not in denied_text.lower()


def test_export_download_fallback_ui_for_calculator_and_grid_desktop_and_phone(stack):
    """In real Chrome at desktop and 390px phone width, both calculators and review grids explain why a workbook
    can't be saved in the room before clicking and still download it with the plain sentence (late joiner & archived)."""
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess = stack["core"], stack["session"]

    # 1. Private room with a calculator AND a review grid created before Chloe joins at epoch 2
    priv = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "private", "name": "Late Joiner Export Desk", "created_by": "ana", "members": ["ben"]},
    ).json()["space_id"]
    sc_priv = core.post(
        f"{sess}/v1/spaces/{priv}/scenarios",
        json={"created_by": "ana", "template_id": "rate-shock", "title": "Pre-Join Credit Model"},
    ).json()["scenario_id"]
    art_priv = core.post(
        f"{sess}/v1/spaces/{priv}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/prejoin-loan.txt",
            "name": "Meridian Loan.txt",
            "kind": "text",
            "size_bytes": 42,
            "chunks": [{"ord": 0, "page": 1, "text": "Governing law is New York."}],
        },
    ).json()["artifact_id"]
    grd_priv = core.post(
        f"{sess}/v1/spaces/{priv}/grids",
        json={
            "created_by": "ana",
            "title": "Pre-Join Covenant Grid",
            "questions": [{"title": "Law", "question": "Governing law?", "answer_type": "text"}],
            "artifact_ids": [art_priv],
        },
    ).json()["grid_id"]
    core.post(f"{sess}/v1/grids/{grd_priv}/stop", json={"actor": "ana"}).raise_for_status()
    core.post(f"{sess}/v1/spaces/{priv}/members", json={"principal_id": "chloe", "added_by": "ana"}).raise_for_status()

    # 2. Archived personal room with a calculator AND a review grid
    core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Ana Active Workspace", "created_by": "ana"},
    ).raise_for_status()
    arch = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Archived Deal Folder", "created_by": "ana"},
    ).json()["space_id"]
    sc_arch = core.post(
        f"{sess}/v1/spaces/{arch}/scenarios",
        json={"created_by": "ana", "template_id": "rate-shock", "title": "Archived Rate Model"},
    ).json()["scenario_id"]
    art_arch = core.post(
        f"{sess}/v1/spaces/{arch}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/arch-loan.txt",
            "name": "Archived Loan.txt",
            "kind": "text",
            "size_bytes": 42,
            "chunks": [{"ord": 0, "page": 1, "text": "Governing law is Delaware."}],
        },
    ).json()["artifact_id"]
    grd_arch = core.post(
        f"{sess}/v1/spaces/{arch}/grids",
        json={
            "created_by": "ana",
            "title": "Archived Loan Grid",
            "questions": [{"title": "Law", "question": "Governing law?", "answer_type": "text"}],
            "artifact_ids": [art_arch],
        },
    ).json()["grid_id"]
    core.post(f"{sess}/v1/grids/{grd_arch}/stop", json={"actor": "ana"}).raise_for_status()
    core.patch(f"{sess}/v1/spaces/{arch}", json={"actor": "ana", "archived": True}).raise_for_status()

    shot_dir_env = os.environ.get("SCENARIO_SCREENSHOT_DIR")
    shot_dir = Path(shot_dir_env) if shot_dir_env else None

    with (
        Served(edge_app, "edge-export-fallback-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/", width=1280, height=900) as chrome,
    ):
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-sign-in"]\'))', timeout=12.0)
        chrome.eval("localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave.theme', 'light'); true")

        checks = [
            (
                "calc-late",
                f"/scenarios/{sc_priv}",
                '[data-testid="scenario-view"]',
                '[data-testid="scenario-export-notice"]',
                '[data-testid="scenario-export-excel"]',
                "Someone joined this room after this calculator was created, so the Excel file can't be saved in the room.",
            ),
            (
                "grid-late",
                f"/grids/{grd_priv}",
                '[data-testid="grid-export-excel"]',
                '[data-testid="grid-export-notice"]',
                '[data-testid="grid-export-excel"]',
                "Someone joined this room after this grid was created, so the Excel file can't be saved in the room.",
            ),
            (
                "calc-archived",
                f"/scenarios/{sc_arch}",
                '[data-testid="scenario-view"]',
                '[data-testid="scenario-export-notice"]',
                '[data-testid="scenario-export-excel"]',
                "This room is archived, so the Excel file can't be saved in the room.",
            ),
            (
                "grid-archived",
                f"/grids/{grd_arch}",
                '[data-testid="grid-export-excel"]',
                '[data-testid="grid-export-notice"]',
                '[data-testid="grid-export-excel"]',
                "This room is archived, so the Excel file can't be saved in the room.",
            ),
        ]

        for label, path, ready_sel, notice_sel, btn_sel, expected_reason in checks:
            chrome.set_viewport(1280, 900, mobile=False)
            chrome.goto(f"{edge_srv.url}{path}")
            chrome.wait_for(f"Boolean(document.querySelector({json.dumps(ready_sel)}))", timeout=12.0)
            chrome.wait_for(f"Boolean(document.querySelector({json.dumps(notice_sel)}))", timeout=12.0)

            # 1. Pre-click plain sentence is visible BEFORE clicking and button says "Download Excel"
            notice_text = chrome.eval(f"document.querySelector({json.dumps(notice_sel)}).innerText")
            btn_text = chrome.eval(f"document.querySelector({json.dumps(btn_sel)}).innerText")
            assert expected_reason in notice_text, (label, notice_text)
            assert "Download Excel" in btn_text, (label, btn_text)
            if label == "calc-archived":
                assert not chrome.eval(
                    "[...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Save case')"
                )

            chrome.screenshot(shot_dir / f"{label}-desktop.png" if shot_dir else None, width=1280, height=900)

            # 2. Clicking Download Excel triggers download and displays toast with filename + plain reason
            chrome.click(btn_sel)
            chrome.wait_for(
                f"document.body.innerText.includes('Downloaded ') && document.body.innerText.includes({json.dumps(expected_reason)})",
                timeout=12.0,
            )
            chrome.screenshot(shot_dir / f"{label}-toast-desktop.png" if shot_dir else None, width=1280, height=900)

            # 3. Check 390x844 phone width layout -> zero horizontal overflow!
            chrome.set_viewport(390, 844, mobile=True, scale=2)
            time.sleep(0.25)
            overflow = chrome.overflow_px()
            chrome.screenshot(shot_dir / f"{label}-phone-390.png" if shot_dir else None)
            assert overflow <= 2, f"{label} horizontal overflow at 390px: {overflow}px"
