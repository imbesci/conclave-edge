from __future__ import annotations

import time

from tests.browser_driver import ChromeSession
from tests.rooms.browser.helpers import _goto, _wait_el, _wait_text


def test_space_aside_pending_approval_respects_send_check_gate(env):
    """P4: In a verification=required room, SpaceAside renders an enabled Approve button without SendCheckPanel
    right beside the blocked ApprovalCard in the feed."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_el(chrome, '[data-testid="conclave-send-check-approval"]')
    time.sleep(0.5)
    state = chrome.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const asideApprove = [...(aside?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Approve');
          return {
            hasAsideApprove: Boolean(asideApprove),
            asideApproveDisabled: asideApprove ? asideApprove.disabled : null,
            asideHasSendCheck: Boolean(aside?.querySelector('[data-testid="conclave-send-check-approval"]')),
          };
        })()"""
    )
    assert state["hasAsideApprove"], "Precondition: pending approval appears in SpaceAside"
    assert state["asideApproveDisabled"] is True or state["asideHasSendCheck"], (
        f"SpaceAside shows enabled Approve button without SendCheckPanel on a blocked required-room email: {state}"
    )


def test_human_chat_message_share_button_must_not_always_404(env):
    """P5: Feed renders a Share button on every human chat message, which always fails with 'unknown message'."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_text(chrome, "Quick human teammate note in deal room")
    clicked = chrome.eval(
        """(() => {
          const msg = [...document.querySelectorAll('.msg-chat, [id^="msg-"]')].find(el => el.innerText.includes('Quick human teammate note in deal room'));
          const shareBtn = [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Share');
          if (!shareBtn) return false;
          shareBtn.click();
          return true;
        })()"""
    )
    if not clicked:
        return
    _wait_el(chrome, '[data-testid="conclave-share-drawer"]')
    chrome.click('[data-testid="conclave-share-drawer"] button[type="submit"]')
    time.sleep(0.6)
    drawer_txt = chrome.eval(
        "document.querySelector('[data-testid=\"conclave-share-drawer\"]')?.innerText || ''"
    )
    assert "unknown message" not in drawer_txt.lower(), (
        f"Share button on human chat message failed with 404 'unknown message': {drawer_txt!r}"
    )


def test_diff_drawer_does_not_render_broken_open_link_for_unsaved_draft(env):
    """P6: DirectEditor 409 conflict 'Compare with v2' renders 'Open Your unsaved version' with artifactId=null."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['md_v1_id']}")
    _wait_el(chrome, '[data-testid="artifact-edit-tab"]')
    chrome.click('[data-testid="artifact-edit-tab"]')
    _wait_el(chrome, '[data-testid="direct-editor"] textarea')
    cur = chrome.eval("document.querySelector('[data-testid=\"direct-editor\"] textarea').value")
    chrome.set_value('[data-testid="direct-editor"] textarea', f"{cur}\nConflicting line")
    time.sleep(0.2)
    chrome.click_text('[data-testid="direct-editor"] button', "Save as v2")
    _wait_el(chrome, '[data-testid="direct-editor"] [role="alert"]')
    chrome.click_text('[data-testid="direct-editor"] button', "Compare with v2")
    _wait_el(chrome, '[aria-label="Side-by-side diff viewer"]')
    has_broken_open = chrome.eval(
        """Boolean([...document.querySelectorAll('[aria-label="Side-by-side diff viewer"] button')].find(b => b.textContent?.includes('Open Your unsaved version')))"""
    )
    assert not has_broken_open, (
        "DiffDrawer rendered 'Open Your unsaved version' button backed by artifactId=null"
    )
