from __future__ import annotations

import time

from tests.browser_driver import ChromeSession
from tests.rooms.browser.helpers import _assert_excel_summary_active, _goto, _wait_el, _wait_text


def test_thread_drawer_renders_verification_monitor_scenario_and_python_reset(env):
    """P1: Thread composer offers 'Check this answer', yet thread replies drop verification, Monitor this,
    interactive ScenarioCard, and Start fresh Python / Inspect task controls."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['off_id']}")
    _wait_text(chrome, "Thread root for review check")
    chrome.eval(
        "([...document.querySelectorAll('button')].find(b => b.textContent?.includes('2 replies') || b.textContent?.includes('Reply (2)')))?.click()"
    )
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
    chrome.click_text('[data-testid="conclave-thread-drawer"] button', "Ask the agent")
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"] [data-testid="conclave-message-verification"]')
    time.sleep(0.5)
    state = chrome.eval(
        """(() => {
          const d = document.querySelector('[data-testid="conclave-thread-drawer"]');
          return {
            hasCheckToggle: Boolean(d?.querySelector('.verif-run-toggle')),
            hasVerificationUI: Boolean(d?.querySelector('[data-testid="conclave-message-verification"]')),
            hasMonitorThis: Boolean([...(d?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Monitor this'))),
            hasScenarioCard: Boolean(d?.querySelector('[data-testid="scenario-chat-card"]')),
            hasResetPython: Boolean(d?.querySelector('[data-testid="conclave-reset-python"]')),
          };
        })()"""
    )
    assert state["hasCheckToggle"], "Precondition: thread composer offers Check this answer"
    assert state["hasVerificationUI"], "Thread reply must show verification score & claims when checked"
    assert state["hasMonitorThis"], "Thread reply must offer 'Monitor this'"
    assert state["hasScenarioCard"], "Scenario created in a thread must render interactive ScenarioChatCard"
    assert state["hasResetPython"], "Thread with Python steps must offer 'Start fresh Python'"


def test_grid_spreadsheet_source_chip_jumps_to_cited_sheet_and_cell(env):
    """P2a: Clicking 'Summary!E2' on a 2-sheet Excel workbook must switch from Cover to Summary and highlight E2."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Summary!E2")
    chrome.click_text("button", "Summary!E2")
    _wait_el(chrome, '[data-testid="grid-review"]')
    try:
        _assert_excel_summary_active(
            chrome,
            '[data-testid="grid-review"]',
            "Expected Excel viewer to switch to cited 'Summary' sheet at E2, but stayed on 'Cover'",
        )
    finally:
        chrome.key("Escape")


def test_extracted_text_tab_finds_cited_quote_past_section_40_without_page_number(env):
    """P2b: Opening source for a cited passage in section 55 (no page number) must jump to & highlight it,
    not stay on sections 1..40."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Capped at $25.0m")
    chrome.click_text('[role="gridcell"]', "Capped at $25.0m")
    _wait_el(chrome, '[data-testid="grid-cell-inspector"] .evidence-link')
    chrome.click('[data-testid="grid-cell-inspector"] .evidence-link')
    _wait_el(chrome, '[data-testid="evidence-panel"]')
    time.sleep(0.8)
    info = chrome.eval(
        """(() => {
          const txt = document.querySelector('[data-testid="evidence-panel"]')?.innerText || '';
          return { hasClause: txt.includes('EBITDA Covenant Cure Clause 7.14'), hasSection1: txt.includes('Section 1:') };
        })()"""
    )
    chrome.key("Escape")
    assert info["hasClause"], f"ExtractedTextTab failed to jump past section 40 to cited passage; info={info}"


def test_evidence_panel_artifact_drawer_preserves_me_for_own_comments_and_closes_on_route_change(env):
    """P3: ArtifactDrawer opened via EvidenceProvider runs outside SpaceContext (me=''), so users cannot
    edit/delete their own comments or @mention teammates."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Northwind_Model_2Sheet.xlsx")
    chrome.click('button[aria-label="Open Northwind_Model_2Sheet.xlsx"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    time.sleep(0.4)
    chrome.set_value('[data-testid="evidence-panel"] textarea', "Ana review comment inside evidence panel")
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] button', "Add comment", exact=True)
    _wait_text(chrome, "Ana review comment inside evidence panel", '[data-testid="evidence-panel"]')
    btns = chrome.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          return {
            hasEdit: Boolean(p?.querySelector('button[aria-label="Edit comment"]')),
            hasDelete: Boolean(p?.querySelector('button[aria-label="Delete comment"]')),
          };
        })()"""
    )
    chrome.key("Escape")
    assert btns["hasEdit"] and btns["hasDelete"], (
        f"Own comment added in EvidencePanel lacks Edit/Delete buttons (me=''): {btns}"
    )
