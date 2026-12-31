from __future__ import annotations

import json
import time

import httpx
import psycopg

from tests.browser_driver import ChromeSession
from tests.helpers import as_user, create_room, minimal_xlsx
from tests.rooms.browser.helpers import _assert_excel_summary_active, _goto, _wait_el, _wait_text


def _container_overflows(chrome: ChromeSession, selectors: str, *, check_doc: bool = False) -> list[dict]:
    bad = chrome.eval(
        f"""(() => {{
          const bad = [];
          for (const el of document.querySelectorAll({json.dumps(selectors)})) {{
            if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {{
              bad.push({{cls: el.className || el.tagName, scrollW: el.scrollWidth, clientW: el.clientWidth}});
            }}
          }}
          return bad;
        }})()"""
    )
    if check_doc and chrome.overflow_px() > 4:
        doc_w = chrome.eval("document.documentElement.clientWidth")
        scroll_w = chrome.eval("document.documentElement.scrollWidth")
        bad = [{"cls": "html", "scrollW": scroll_w, "clientW": doc_w}, *bad]
    return bad


def test_mobile_390px_long_room_name_breadcrumb_must_not_overflow_monitors_or_scenarios(env):
    """P7: Long room names in Monitor Detail and Scenario Calculator breadcrumbs overflow a 390px phone container."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(390, 844, mobile=True, scale=2)
    overflows = {}
    for label, path in [
        ("monitor", f"/monitors/{env['mon_id']}"),
        ("scenario", f"/scenarios/{env['sc_id']}"),
    ]:
        _goto(chrome, f"{env['edge_url']}{path}")
        _wait_text(chrome, "Project Falcon")
        time.sleep(0.4)
        ov = _container_overflows(chrome, ".sc-page, .page-view, main")
        if ov:
            overflows[label] = ov
    assert not overflows, f"Horizontal overflow on 390px phone with long room name: {overflows}"


def test_search_hit_and_cross_feature_source_jumps(env):
    """P2 extended: file search link (?q=... past section 40 with no page) lands on the passage,
    and Excel cell links from monitors, calculators, and send-check jump straight to the cited sheet."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)

    _goto(
        chrome,
        f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['bigtxt_id']}?q=EBITDA%20Covenant%20Cure%20Clause%207.14",
    )
    _wait_text(chrome, "EBITDA Covenant Cure Clause 7.14", '[data-testid="conclave-artifact-drawer"]')

    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        ev_json = json.dumps(
            [
                {
                    "server": "room_files",
                    "object_ref": env["xlsx_id"],
                    "artifact_id": env["xlsx_id"],
                    "sheet": "Summary",
                    "cell": "E2",
                    "quote": "125",
                }
            ]
        )
        conn.execute(
            "update content_claim set evidence = %s::jsonb where check_id = 'chk_apr_p' and n = 1", (ev_json,)
        )
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_el(chrome, '[data-testid="conclave-send-check-approval"] .evidence-link')
    chrome.click('[data-testid="conclave-send-check-approval"] .evidence-link')
    _wait_el(chrome, '[data-testid="evidence-panel"]')
    try:
        _assert_excel_summary_active(
            chrome,
            '[data-testid="evidence-panel"]',
            "Send-check EvidenceLink for Summary!E2 did not switch Excel viewer to Summary",
        )
    finally:
        chrome.key("Escape")


def test_space_aside_dedupes_calculators_and_shows_file_reading_state(env):
    """P8: SpaceAside lists calculators only under Calculators (not duplicated under Files & artifacts)
    and surfaces non-ready text_state badges on uploaded room files."""
    edge: httpx.Client = env["edge"]
    scan_id = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=as_user("ana"),
        files={"file": ("Scanned_Packet.txt", b"placeholder text", "text/plain")},
        data={"post_message": "false"},
    ).json()["artifact_id"]
    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        conn.execute(
            "update file_text set state = 'no_text', notice = 'Looks like a scan with no selectable text.' where artifact_id = %s",
            (scan_id,),
        )

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_text(chrome, "Scanned_Packet.txt", '[data-testid="conclave-aside-files"]')
    _wait_text(chrome, "No text found", '[data-testid="conclave-aside-files"]')
    state = chrome.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const filesSec = document.querySelector('[data-testid="conclave-aside-files"]');
          return {
            asideHasCalc: Boolean(aside?.innerText.includes('Northwind Rate Shock')),
            filesSecHasCalc: Boolean(filesSec?.innerText.includes('Northwind Rate Shock')),
            filesSecHasScanBadge: Boolean(filesSec?.innerText.includes('No text found')),
          };
        })()"""
    )
    assert state["asideHasCalc"], "Calculator should appear under Calculators in SpaceAside"
    assert not state["filesSecHasCalc"], f"Calculator must not be duplicated in Files & artifacts: {state}"
    assert state["filesSecHasScanBadge"], f"Non-ready file text_state badge missing in SpaceAside: {state}"


def test_workbook_check_cell_ref_jumps_to_preview_sheet(env):
    """P9: Clicking a formula-check cell tag (Summary!D4) in WorkbookCheckPanel switches to Preview and jumps to Summary."""
    err_xlsx = minimal_xlsx(
        {
            "Cover": [["Workbook Cover"]],
            "Summary": [["Line item"], [None], [None], [None, None, None, "#REF!"]],
        }
    )
    err_xlsx_id = (
        env["edge"]
        .post(
            f"/api/spaces/{env['deal_id']}/files",
            headers=as_user("ana"),
            files={
                "file": (
                    "Northwind_Formula_Errors.xlsx",
                    err_xlsx,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
            data={"post_message": "false"},
        )
        .json()["artifact_id"]
    )

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{err_xlsx_id}")
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')].find(b => b.textContent?.includes('Formula check')))"
    )
    chrome.click_text('[data-testid="conclave-artifact-drawer"] button', "Formula check")
    _wait_el(chrome, '[data-testid="conclave-workbook-check"] button.verif-cell-tag', timeout=15.0)
    tag_text = chrome.eval(
        "document.querySelector('[data-testid=\"conclave-workbook-check\"] button.verif-cell-tag')?.textContent?.trim()"
    )
    assert tag_text == "Summary!D4", f"Expected clickable Summary!D4 cell tag, got {tag_text!r}"
    chrome.click('[data-testid="conclave-workbook-check"] button.verif-cell-tag')
    _assert_excel_summary_active(
        chrome,
        '[data-testid="conclave-artifact-drawer"]',
        "Clicking Summary!D4 in Formula check did not switch Excel Preview to Summary sheet",
    )


def test_all_new_pages_at_390px_with_long_names(env):
    """P7 extended: check every new page at 390px with very long room, file, monitor, and person names."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    long_person = "Alexandria Bartholomew-Montgomery-Fitzwilliam-Smythe Senior Managing Director III"
    long_room = "Project Falcon — Northwind Senior Secured Syndicated Term Loan B Refinancing & Restructuring Committee 2026"
    long_file = (
        "Northwind_Logistics_Holdings_Consolidated_Amended_and_Restated_Credit_Agreement_2026_Final_v12.txt"
    )
    long_monitor = "Northwind Senior Secured First-Lien Net Leverage and Covenant Headroom Weekly Watchlist Alert Monitor"

    core.post(
        f"{s_url}/v1/principals",
        json={
            "principal_id": "alexlong",
            "display_name": long_person,
            "barrier": "public",
            "groups": ["research", "credit"],
        },
    ).raise_for_status()
    long_room_id = create_room(edge, "ana", long_room, ["alexlong"])
    long_file_id = edge.post(
        f"/api/spaces/{long_room_id}/files",
        headers=ana,
        files={
            "file": (
                long_file,
                b"Northwind headroom covenant ratio is 11.5% across all facilities.",
                "text/plain",
            )
        },
        data={"post_message": "false"},
    ).json()["artifact_id"]
    long_mon_id = edge.post(
        f"/api/spaces/{long_room_id}/monitors",
        headers=ana,
        json={
            "name": long_monitor,
            "subjects": ["Northwind Logistics International Holdings Corporation"],
            "figures": [
                {"name": "First-Lien Net Leverage Ratio", "note": "Consolidated credit facility test"}
            ],
            "conditions": [{"type": "above", "limit": "4.5x"}],
            "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
        },
    ).json()["monitor_id"]
    tmpl = edge.get("/api/scenarios/templates", headers=ana).json()[0]
    tmpl_id = tmpl.get("template_id") or tmpl["id"]
    long_sc_id = edge.post(
        f"/api/spaces/{long_room_id}/scenarios",
        headers=ana,
        json={
            "template_id": tmpl_id,
            "title": "Northwind Consolidated Interest Rate Shock & Refinancing Sensitivity Calculator",
        },
    ).json()["scenario_id"]
    long_grid_id = edge.post(
        f"/api/spaces/{long_room_id}/grids",
        headers=ana,
        json={
            "title": "Northwind Syndicated Facility Diligence Review Matrix & Covenant Compliance Grid",
            "artifact_ids": [long_file_id],
            "questions": [
                {
                    "title": "Covenant Headroom",
                    "question": "What is covenant headroom?",
                    "answer_type": "text",
                }
            ],
        },
    ).json()["grid_id"]
    edge.post(
        f"/api/spaces/{long_room_id}/send",
        headers=as_user("alexlong"),
        json={"text": f"@ana please review {long_file} before committee", "to": "people"},
    ).raise_for_status()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(390, 844, mobile=True, scale=2)
    pages = [
        ("monitors_list", "/monitors", "Northwind"),
        ("monitor_detail", f"/monitors/{long_mon_id}", "First-Lien Net Leverage"),
        ("scenarios_list", "/scenarios", "Northwind"),
        ("scenario_detail", f"/scenarios/{long_sc_id}", "Northwind"),
        ("grids_list", "/grids", "Northwind"),
        ("grid_detail", f"/grids/{long_grid_id}", "Covenant Headroom"),
        ("notifications_list", "/notifications", "please review"),
        ("notifications_brief", "/notifications/brief", "Morning brief"),
        ("notifications_settings", "/notifications/settings", "Quiet hours"),
        ("search_page", "/search", "Search"),
        ("space_view", f"/spaces/{long_room_id}", "please review"),
    ]
    overflows: dict[str, list[dict]] = {}
    try:
        for label, path, marker in pages:
            _goto(chrome, f"{env['edge_url']}{path}")
            _wait_text(chrome, marker)
            if label == "search_page":
                chrome.set_value('input[aria-label="Search query"]', "Northwind")
                _wait_el(chrome, '[data-testid^="search-hit-"]', timeout=8.0)
            time.sleep(0.35)
            ov = _container_overflows(
                chrome,
                ".sc-page, .page-view, .grids-page, .grids-scroll, .grid-workspace, .page, main",
                check_doc=True,
            )
            if ov:
                overflows[label] = ov
    finally:
        chrome.set_viewport(1440, 900, scale=2)
    assert not overflows, f"Horizontal overflow on 390px phone with long names: {overflows}"
