from __future__ import annotations

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served
from tests.helpers import as_user


def test_thread_model_and_thinking_switcher_e2e(client, stack):
    """Per-thread model switcher & thinking level configuration (API + real headless Chrome E2E):
    - Non-admin users can read GET /api/models (200) and pass model_id/thinking_level to runs (422 on invalid level).
    - Choosing a model + thinking level persists per thread independently across sessions & rooms.
    - Selecting a non-reasoning model hides the thinking pill cleanly and omits thinking_level.
    - A picked model's exact model_id + thinking_level are forwarded to agents /v1/runs."""
    from edge_api.app import app as edge_app

    h_chloe = as_user("chloe")
    r_models = client.get("/api/models", headers=h_chloe)
    assert r_models.status_code == 200
    cat = r_models.json()
    assert cat["provider"] == "openrouter"
    assert any(
        m["id"] == "anthropic/claude-opus-4.6" and "max" in m["thinking_levels"] for m in cat["models"]
    )

    sp_api = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Model API Check"}).json()[
        "space_id"
    ]
    bad_think = client.post(
        f"/api/spaces/{sp_api}/runs",
        headers=h_chloe,
        json={"prompt": "Hi", "thinking_level": "ultra-bogus"},
    )
    assert bad_think.status_code == 422

    runs_before = len(stack["agents_seen"]["runs"])
    ok_run = client.post(
        f"/api/spaces/{sp_api}/runs",
        headers=h_chloe,
        json={"prompt": "Analyze rates", "model_id": "openai/gpt-5.4", "thinking_level": "xhigh"},
    )
    assert ok_run.status_code == 201
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    sent = stack["agents_seen"]["runs"][-1]
    assert sent["model_id"] == "openai/gpt-5.4"
    assert sent["thinking_level"] == "xhigh"

    require_chrome()

    sp_a = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Alpha"}).json()[
        "space_id"
    ]
    sp_b = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Beta"}).json()[
        "space_id"
    ]
    assert sp_a and sp_b

    with (
        Served(edge_app, "edge-model-switcher-e2e") as edge_srv,
        ChromeSession(edge_srv.url, width=1280, height=900) as chrome,
    ):
        chrome.sign_in_dev("chloe")

        chrome.wait_for(
            "Array.from(document.querySelectorAll('.session-item button.ri')).some(b => b.textContent.includes('Thread Alpha'))"
        )
        chrome.click_text(".session-item button.ri", "Thread Alpha")
        chrome.wait_for(
            "Boolean(document.querySelector('button[aria-label=\"Choose model for this thread\"]'))"
        )

        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).some(b => b.textContent.includes('Claude Opus 4.6'))"
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-opt', "Claude Opus 4.6")
        if not chrome.eval("Boolean(document.querySelector('[data-testid=\"conclave-model-popover\"]'))"):
            chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-think-opt')).some(b => b.textContent.includes('Max'))"
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-think-opt', "Max")
        chrome.key("Escape")
        chrome.wait_for("!document.querySelector('[data-testid=\"conclave-model-popover\"]')")

        runs_cnt = len(stack["agents_seen"]["runs"])
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Deep credit stress test")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_until(lambda: len(stack["agents_seen"]["runs"]) > runs_cnt, msg="Thread Alpha run")
        assert len(stack["agents_seen"]["runs"]) == runs_cnt + 1
        alpha_run = stack["agents_seen"]["runs"][-1]
        assert alpha_run["model_id"] == "anthropic/claude-opus-4.6"
        assert alpha_run["thinking_level"] == "max"

        chrome.wait_for(
            "(document.querySelector('.turn-model-meta')?.textContent || '').includes('Claude Opus 4.6')"
        )
        meta_txt = chrome.eval("document.querySelector('.turn-model-meta')?.textContent?.trim() || ''")
        assert "Claude Opus 4.6" in meta_txt and "Max" in meta_txt, (
            f"Unexpected turn model meta: {meta_txt!r}"
        )

        chrome.click_text(".session-item button.ri", "Thread Beta")
        chrome.wait_for(
            "(document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.title || \"\").includes('Default')"
        )
        beta_pill = chrome.eval(
            'document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.title || ""'
        )
        assert "Default" in beta_pill, f"Thread Beta should still be Default, got: {beta_pill!r}"

        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).some(b => b.textContent.includes('GPT-4.1'))"
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-opt', "GPT-4.1")
        chrome.wait_for("!document.querySelector('[data-testid=\"conclave-model-popover\"]')")
        assert (
            chrome.eval(
                "Boolean(document.querySelector('button[aria-label=\"Configure thinking level for this thread\"]'))"
            )
            is False
        )
        assert (
            chrome.eval(
                "Boolean(document.querySelector('button[aria-label=\"Choose model for this thread\"] .model-think-chip'))"
            )
            is False
        )
        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-model-popover\"]'))")
        assert (
            chrome.eval(
                "document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-think-opt').length"
            )
            == 0
        )
        chrome.key("Escape")
        chrome.wait_for("!document.querySelector('[data-testid=\"conclave-model-popover\"]')")

        chrome.click_text(".session-item button.ri", "Thread Alpha")
        chrome.wait_for(
            "(document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.textContent || \"\").includes('Claude Opus 4.6')"
        )
        alpha_pill = chrome.eval(
            'document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.textContent?.trim() || ""'
        )
        alpha_think = chrome.eval(
            'document.querySelector(\'button[aria-label="Choose model for this thread"] .model-think-chip\')?.textContent?.trim() || ""'
        )
        assert "Claude Opus 4.6" in alpha_pill, f"Thread Alpha lost model selection: {alpha_pill!r}"
        assert "Max" in alpha_think, f"Thread Alpha lost thinking selection: {alpha_think!r}"

        chrome.click_text("nav.nav button.ri", "Equities Division")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-composer\"] button')).some(b => b.textContent.includes('Message people'))"
        )

        arts_before = len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json())
        chrome.eval(
            """(() => {
              const dt = new DataTransfer();
              dt.items.add(new File(['hello world'], 'staged-check.txt', { type: 'text/plain' }));
              const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
              document.querySelector('main.drop-host')?.dispatchEvent(ev);
            })()"""
        )
        chrome.wait_for(
            'Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Remove staged file"]\'))'
        )
        assert chrome.eval(
            "(document.querySelector('[data-testid=\"conclave-composer\"] .chips')?.textContent || \"\").includes('staged-check.txt')"
        )
        assert len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json()) == arts_before, (
            "Dropped file should NOT upload until user clicks Send"
        )
        chrome.click('[data-testid="conclave-composer"] button[aria-label="Remove staged file"]')
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Remove staged file"]\')'
        )

        runs_before_chat = len(stack["agents_seen"]["runs"])
        chrome.click_text('[data-testid="conclave-composer"] button', "Message people")
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Hey team, checking in")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('Hey team, checking in')"
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat, (
            "Message to people should not invoke the agent"
        )

        chrome.click_text('[data-testid="conclave-composer"] button', "Ask the agent")
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Summarize equities exposure")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_until(
            lambda: len(stack["agents_seen"]["runs"]) > runs_before_chat, msg="Ask the agent run"
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat + 1
        assert stack["agents_seen"]["runs"][-1]["prompt"] == "Summarize equities exposure"
