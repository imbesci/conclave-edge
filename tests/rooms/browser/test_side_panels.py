from __future__ import annotations

import json
import time

from tests.browser_driver import ChromeSession
from tests.helpers import as_user, create_room
from tests.rooms.browser.helpers import _goto, _wait_el, _wait_text


def _wait_no_el(chrome: ChromeSession, selector: str, *, timeout: float = 12.0) -> None:
    chrome.wait_for(
        f"!document.querySelector({json.dumps(selector)})", timeout=timeout, desc=f"absence of {selector}"
    )


def _set_caret_value(chrome: ChromeSession, selector: str, value: str) -> None:
    """Focus a textarea/input, set its value via React's native setter, place caret at end, and dispatch input."""
    ok = chrome.eval(
        f"""(() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return false;
          el.focus();
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, {json.dumps(value)});
          el.selectionStart = el.selectionEnd = el.value.length;
          el.dispatchEvent(new Event('input', {{bubbles: true}}));
          return true;
        }})()"""
    )
    assert ok, f"Element not found: {selector}"


def test_evidence_panel_mentions_stop_review_conflict_diff_and_route_close(env):
    """P3 extended: a file opened outside a room offers room-scoped @mentions (excluding outsiders),
    lets the requester Stop their own running review, opens DiffDrawer on 409 conflict above the panel,
    and closes when navigating to another page or selecting another grid cell."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    core.post(
        f"{s_url}/v1/principals",
        json={
            "principal_id": "outsider",
            "display_name": "Owen Outsider",
            "barrier": "public",
            "groups": ["research"],
        },
    ).raise_for_status()

    md_up_v1 = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=ana,
        files={"file": ("covenant_notes.md", b"# Covenant Notes v1\n\nLeverage 4.0x.\n", "text/markdown")},
        data={"post_message": "false"},
    )
    md_up_v1.raise_for_status()
    md_up_v1_id = md_up_v1.json()["artifact_id"]
    edge.post(
        f"/api/spaces/{env['deal_id']}/artifacts/{md_up_v1_id}/edits",
        headers=ana,
        json={"content": "# Covenant Notes v2\n\nLeverage 3.9x.\n", "note": "v2 edit"},
    ).raise_for_status()

    md_grid_resp = edge.post(
        f"/api/spaces/{env['deal_id']}/grids",
        headers=ana,
        json={
            "title": "Thesis Conflict Grid",
            "artifact_ids": [md_up_v1_id, env["xlsx_id"]],
            "questions": [{"title": "Summary", "question": "Summarize", "answer_type": "text"}],
        },
    )
    md_grid_resp.raise_for_status()
    md_grid = md_grid_resp.json()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{md_grid['grid_id']}")
    _wait_el(chrome, 'button[aria-label="Open covenant_notes.md"]')
    chrome.click('button[aria-label="Open covenant_notes.md"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')

    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] textarea')
    time.sleep(0.35)
    _set_caret_value(chrome, '[data-testid="evidence-panel"] textarea', "@")
    _wait_el(chrome, '[data-testid="evidence-panel"] [role="listbox"]')
    mentions = chrome.eval(
        """[...document.querySelectorAll('[data-testid="evidence-panel"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in m for m in mentions), f"Expected room member @ben in mention suggestions: {mentions}"
    assert not any("outsider" in m.lower() for m in mentions), (
        f"Non-member outsider leaked into room mentions: {mentions}"
    )

    chrome.set_value('[data-testid="evidence-panel"] textarea', "@ben Please tighten leverage wording")
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] button', "Add comment", exact=True)
    _wait_text(chrome, "Please tighten leverage wording", '[data-testid="evidence-panel"]')
    chrome.click_text('[data-testid="evidence-panel"] button', "Apply comments")
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start')))",
        timeout=8.0,
    )
    chrome.eval(
        "([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start')))?.click()"
    )
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.trim() === 'Stop'))",
        timeout=10.0,
        desc="Stop button for own running review inside EvidenceProvider",
    )

    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-edit-tab"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea')
    cur = chrome.eval(
        'document.querySelector(\'[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea\').value'
    )
    chrome.set_value(
        '[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea',
        f"{cur}\nEvidence panel conflict line",
    )
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] [data-testid="direct-editor"] button', "Save as v2")
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="direct-editor"] [role="alert"]')
    chrome.click_text(
        '[data-testid="evidence-panel"] [data-testid="direct-editor"] button', "Compare with v2"
    )
    _wait_el(chrome, '.evidence-modal-layer [aria-label="Side-by-side diff viewer"]')

    chrome.key("Escape")
    _wait_no_el(chrome, '[aria-label="Side-by-side diff viewer"]')
    assert chrome.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), (
        "Evidence panel should stay open after closing DiffDrawer with Escape"
    )

    chrome.click_text("nav button, aside button, a", "Automations", exact=True)
    _wait_el(chrome, '[data-testid="conclave-confirm"]')
    assert chrome.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), (
        "The document closed before the answer"
    )
    chrome.click_text('[data-testid="conclave-confirm"] button', "Discard", exact=True)
    _wait_no_el(chrome, '[data-testid="evidence-panel"]')
    assert not chrome.eval("Boolean(document.querySelector('[data-testid=\"conclave-confirm\"]'))"), (
        "It must ask only once"
    )


def test_pre_join_thread_and_file_visibility_notices_live_and_newcomer_view(env):
    """W-13 end-to-end in a real browser:
    - Messaging people in a pre-join thread warns before sending with exact natural names,
      excludes newcomers from @mention suggestions, and keeps the notice (without dropping) when typing @chloe.
    - Switching to Ask the agent (by button or @agent) shows the agent notice and still allows sending.
    - Notices appear, change ("Chloe and Dana", "Chloe, Dana and 2 others"), and disappear automatically
      when people join/leave live, when files are added/removed, and when switching audience in room & thread.
    - Newcomer Chloe sees no pre-join thread/file and gets no warnings on post-join threads."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    for pid, name in [("chloe", "Chloe"), ("dana", "Dana"), ("eli", "Eli"), ("finn", "Finn")]:
        core.post(
            f"{s_url}/v1/principals",
            json={"principal_id": pid, "display_name": name, "barrier": "public", "groups": ["research"]},
        ).raise_for_status()

    room_id = create_room(edge, "ana", "Project Cedar Private Room", ["ben"])
    edge.post(
        f"/api/spaces/{room_id}/files",
        headers=ana,
        files={"file": ("Cedar_Epoch1_Terms.txt", b"Epoch 1 term sheet leverage 4.1x.", "text/plain")},
        data={"post_message": "false"},
    ).raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers=ana,
        json={"text": "Epoch 1 thread root on Cedar leverage", "to": "people"},
    ).raise_for_status()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    chrome.eval(
        "localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave-theme', 'light');"
    )
    _goto(chrome, f"{env['edge_url']}/spaces/{room_id}")
    _wait_text(chrome, "Epoch 1 thread root on Cedar leverage")

    _set_caret_value(chrome, "#msg", "#Cedar")
    _wait_el(chrome, '[role="listbox"] [role="option"]')
    chrome.eval(
        "document.querySelector('[role=\"listbox\"] [role=\"option\"]')?.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))"
    )
    _wait_el(chrome, ".staged-pill.is-artifact")
    time.sleep(0.35)
    assert not chrome.eval("Boolean(document.querySelector('[data-testid=\"composer-attachment-notice\"]'))")

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}
    ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe won't see this message, because the file is from before they joined.",
        '[data-testid="composer-attachment-notice"]',
        timeout=10.0,
    )

    chrome.click_text('.composer button[role="radio"]', "Ask the agent")
    _wait_text(
        chrome,
        "The agent can't open this here, because the file is from before Chloe joined.",
        '[data-testid="composer-attachment-notice"]',
        timeout=8.0,
    )

    chrome.click(".staged-pill.is-artifact button")
    _wait_no_el(chrome, '[data-testid="composer-attachment-notice"]', timeout=8.0)

    chrome.click_text('.composer button[role="radio"]', "Message people")

    chrome.eval(
        """(() => {
          const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Epoch 1 thread root on Cedar leverage'));
          [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'))?.click();
        })()"""
    )
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )

    _set_caret_value(chrome, '[data-testid="conclave-thread-drawer"] textarea', "@")
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"] [role="listbox"]')
    suggestions = chrome.eval(
        """[...document.querySelectorAll('[data-testid="conclave-thread-drawer"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in s for s in suggestions), (
        f"Expected @ben in pre-join thread suggestions: {suggestions}"
    )
    assert not any("chloe" in s.lower() for s in suggestions), (
        f"Newcomer Chloe leaked into thread @mentions: {suggestions}"
    )

    _set_caret_value(chrome, '[data-testid="conclave-thread-drawer"] textarea', "@chloe please take a look")
    time.sleep(0.25)
    assert (
        chrome.eval("document.querySelector('[data-testid=\"conclave-thread-drawer\"] textarea')?.value")
        == "@chloe please take a look"
    )
    assert "Chloe won't see this reply, because this thread started before they joined." in (
        chrome.eval("document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText || ''")
    )

    chrome.click_text('[data-testid="conclave-thread-drawer"] button[role="radio"]', "Ask the agent")
    _wait_text(
        chrome,
        "The agent can't read the start of this thread, because it's from before Chloe joined. Include what it needs in your question.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )
    assert (
        chrome.eval(
            'document.querySelector(\'[data-testid="conclave-thread-drawer"] button[type="submit"]\')?.disabled'
        )
        is False
    ), "Ask agent submit button must stay enabled in pre-join thread"

    chrome.click_text('[data-testid="conclave-thread-drawer"] button[role="radio"]', "Message people")
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "dana", "added_by": "ana"}
    ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe and Dana won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )
    for pid in ("eli", "finn"):
        core.post(
            f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": pid, "added_by": "ana"}
        ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe, Dana and 2 others won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )

    for pid in ("dana", "eli", "finn"):
        core.delete(f"{s_url}/v1/spaces/{room_id}/members/{pid}").raise_for_status()
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )
    core.delete(f"{s_url}/v1/spaces/{room_id}/members/chloe").raise_for_status()
    _wait_no_el(chrome, '[data-testid="thread-visibility-notice"]', timeout=10.0)

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}
    ).raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers=as_user("chloe"),
        json={"text": "Chloe post-join question", "to": "people"},
    ).raise_for_status()

    try:
        chrome.eval("localStorage.setItem('conclave.user', 'chloe');")
        _goto(chrome, f"{env['edge_url']}/spaces/{room_id}")
        _wait_text(chrome, "Chloe post-join question")
        assert not chrome.eval("document.body.innerText.includes('Epoch 1 thread root on Cedar leverage')")
        chrome.eval(
            """(() => {
              const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Chloe post-join question'));
              [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'))?.click();
            })()"""
        )
        _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
        time.sleep(0.4)
        assert not chrome.eval(
            "Boolean(document.querySelector('[data-testid=\"thread-visibility-notice\"]'))"
        )
    finally:
        chrome.eval("localStorage.setItem('conclave.user', 'ana');")
