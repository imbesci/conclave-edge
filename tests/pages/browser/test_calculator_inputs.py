from __future__ import annotations

import copy
import time
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

from tests.browser_driver import ChromeSession
from tests.pages.browser.helpers import (
    MockAppServer,
    _clear_input,
    _clone_scenario,
    _focus_select,
    _json_getter,
    _mount_empty_gets,
    _sample_scenario_detail,
    _type_text,
    _wait_click_text,
)


def _setup_single_scenario(detail: dict[str, Any]) -> Callable[[FastAPI], None]:
    def setup(app: FastAPI) -> None:
        app.add_api_route("/api/scenarios/scn_1", _json_getter(detail), methods=["GET"])
        _mount_empty_gets(app, "/api/spaces/spc_deal/scenarios")

    return setup


def test_per_period_inputs_keep_draft_and_decimals():
    """A49: per-period calculator boxes keep typed text ('12.', '-', '', '1,250.5') without dropping '.' or reverting mid-typing."""
    with (
        MockAppServer(_setup_single_scenario(_sample_scenario_detail())) as srv,
        ChromeSession(f"{srv.url}/") as chrome,
    ):
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-pp-ebitda-0'))")

        _clear_input(chrome, "#sc-pp-ebitda-0")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == ""
        _type_text(chrome, "12.")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12."
        _type_text(chrome, "5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText"
        )
        assert "$62.5m" in out_txt, out_txt

        _clear_input(chrome, "#sc-pp-ebitda-0")
        _type_text(chrome, "-")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-"
        _type_text(chrome, "4.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-4.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText"
        )
        assert "$45.5m" in out_txt, out_txt

        _clear_input(chrome, "#sc-pp-ebitda-0")
        _type_text(chrome, "1,250.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "1,250.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText"
        )
        assert "$1,300.5m" in out_txt, out_txt


def test_scalar_inputs_revert_invalid_and_allow_date_typing():
    """A50: typing '12' when max=10 keeps visible reason and reverts to prior value (5, not 1) on blur; dates can be typed."""
    with (
        MockAppServer(_setup_single_scenario(_sample_scenario_detail())) as srv,
        ChromeSession(f"{srv.url}/") as chrome,
    ):
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "12")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "12"
        err_while = chrome.eval(
            "document.querySelector('#sc-in-leverage').closest('.sc-input-row').querySelector('[role=\"alert\"]')?.innerText || ''"
        )
        assert "10" in err_while, f"Expected range error while typing '12', got: {err_while!r}"

        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "5"
        doubled_txt = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-doubled\"]').innerText"
        )
        assert "10.00x" in doubled_txt, f"Expected model reverted to 5 (10.00x), got: {doubled_txt!r}"
        err_after = chrome.eval(
            "document.querySelector('#sc-in-leverage').closest('.sc-input-row').querySelector('[role=\"alert\"]')?.innerText || ''"
        )
        assert "10" in err_after, f"Expected refusal reason to remain visible on blur, got: {err_after!r}"

        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "7")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "7"
        chrome.key("Escape")
        time.sleep(0.1)
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "5"
        doubled_after_esc = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-doubled\"]').innerText"
        )
        assert "10.00x" in doubled_after_esc, doubled_after_esc

        chrome.eval("document.querySelector('#sc-in-maturity').focus()")
        if chrome.eval("document.querySelector('#sc-in-maturity').type") == "date":
            _type_text(chrome, "09152028")
        else:
            _clear_input(chrome, "#sc-in-maturity")
            _type_text(chrome, "2028-09-15")
        chrome.eval("document.querySelector('#sc-in-maturity').blur()")
        time.sleep(0.15)
        mat_val = chrome.eval("document.querySelector('#sc-in-maturity').value")
        assert mat_val == "2028-09-15", f"Expected typed date 2028-09-15, got: {mat_val!r}"
        year_txt = chrome.eval(
            "document.querySelector('[data-testid=\"scenario-output-mat_year\"]').innerText"
        )
        assert "2,028" in year_txt or "2028" in year_txt, year_txt


def test_scenario_save_conflict_prompt():
    """A17: saving a calculator sends base_version; 409 newer_version prompts Open version N / Save mine as version N+1 without losing edits."""
    v1 = _sample_scenario_detail()
    v5 = _clone_scenario(
        v1,
        "scn_5",
        5,
        saved_by="ben",
        saved_by_name="Ben Ortiz",
        save_note="Updated spread",
        versions=[
            {
                "scenario_id": "scn_5",
                "series_id": "ser_1",
                "version": 5,
                "parent_scenario_id": "scn_1",
                "title": "Input Audit Model",
                "saved_by": "ben",
                "saved_by_name": "Ben Ortiz",
                "save_note": "Updated spread",
                "headline": [],
                "created_at": "2026-12-24T12:00:00Z",
            },
            *v1["versions"],
        ],
    )
    v6_default = _clone_scenario(
        v5, "scn_6", 6, cases=[{"name": "Stress Case", "values": {"leverage": 7}, "note": "My stress note"}]
    )

    save_calls: list[dict[str, Any]] = []
    v1_refreshed = False

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/{sid}")
        def get_scn(sid: str) -> dict[str, Any]:
            if sid == "scn_5":
                return v5
            if sid == "scn_6":
                return v6_default
            if v1_refreshed:
                return {**copy.deepcopy(v1), "latest_scenario_id": "scn_5", "versions": v5["versions"]}
            return v1

        _mount_empty_gets(app, "/api/spaces/spc_deal/scenarios")

        @app.post("/api/scenarios/scn_1/versions")
        async def save_ver(request: Request) -> Response:
            nonlocal v1_refreshed
            payload = await request.json()
            save_calls.append(payload)
            if not payload.get("overwrite_newer"):
                v1_refreshed = True
                return JSONResponse(
                    status_code=409,
                    content={
                        "detail": {
                            "code": "newer_version",
                            "message": "Ben Ortiz saved version 5 while you were editing.",
                            "version": 5,
                            "saved_by": "Ben Ortiz",
                            "saved_at": "2026-12-24T12:00:00Z",
                        }
                    },
                )
            v6 = _clone_scenario(v5, "scn_6", 6, cases=payload.get("cases"))
            return JSONResponse(status_code=201, content=v6)

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "7")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)

        _wait_click_text(chrome, "Save case", exact=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-case-name'))")
        _focus_select(chrome, "#sc-case-name")
        _type_text(chrome, "Stress Case")
        _focus_select(chrome, "#sc-save-note")
        _type_text(chrome, "My stress note")
        _wait_click_text(chrome, "Save v2", '[role="dialog"] button')
        chrome.wait_for(
            "document.body.innerText.includes('Ben Ortiz saved version 5 while you were editing')"
        )

        assert len(save_calls) == 1
        assert save_calls[0].get("base_version") == 1
        assert not save_calls[0].get("overwrite_newer")

        dialog_txt = chrome.eval("document.querySelector('[role=\"dialog\"]').innerText")
        assert "Open version 5" in dialog_txt, dialog_txt
        assert "Save mine as version 6" in dialog_txt, dialog_txt

        _wait_click_text(chrome, "Save mine as version 6", '[role="dialog"] button')
        chrome.wait_for("window.location.pathname === '/scenarios/scn_6'")
        assert len(save_calls) == 2
        assert save_calls[1].get("overwrite_newer") is True
        assert save_calls[1].get("base_version") == 1
        assert save_calls[1]["cases"][0]["name"] == "Stress Case"
        assert save_calls[1]["cases"][0]["values"]["leverage"] == 7
        assert save_calls[1]["note"] == "My stress note"

        chrome.goto(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")
        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "8")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)
        _wait_click_text(chrome, "Save as new base")
        chrome.wait_for("Boolean(document.querySelector('[role=\"dialog\"]'))")
        _wait_click_text(chrome, "Save", '[role="dialog"] button')
        chrome.wait_for("document.body.innerText.includes('Open version 5')")
        _wait_click_text(chrome, "Open version 5", '[role="dialog"] button')
        chrome.wait_for("window.location.pathname === '/scenarios/scn_5'")
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"scenario-view\"]')?.innerText || '').includes('Version 5')"
        )
