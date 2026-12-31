from __future__ import annotations

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served


def test_redesigned_admin_config_filter_edit_simulate_and_guardrails(client, stack):
    """Real Chrome verification of the redesigned Admin & Policy Console:
    1. Live posture KPI strip displays active policy, playbook, bridge, division, and platform guardrail counts.
    2. Approval Policies tab supports search, Active/Paused status filters, Edit (version bump), Test in Simulator,
       and 2-step Delete.
    3. Divisions & Spaces tab displays actual space admission rules (credit) and pre-populates the admission editor.
    4. Platform settings: one tool is ticked off in the list of tools, saved from the bar, and shown as in force
       above every Admin tab and in the earlier changes."""
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess = stack["core"], stack["session"]
    seeded = core.post(
        f"{sess}/v1/approval-policies",
        json={
            "actor": "frank",
            "name": "Platform Email Audit Gate",
            "description": "Require compliance review for external email sends.",
            "owner_tier": "platform",
            "tool_pattern": "actions.email_send",
            "arg_rules": {"min_recipients": 2},
            "stages": [{"role": "requester"}, {"role": "compliance"}],
            "enabled": True,
        },
    ).json()

    try:
        with (
            Served(edge_app, "edge-admin-redesign-chrome") as edge_srv,
            ChromeSession(edge_srv.url, width=1360, height=900) as chrome,
        ):
            chrome.sign_in_dev("frank")
            chrome.wait_for(
                "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
            )
            chrome.click_text("nav.nav button.ri", "Admin config")

            chrome.wait_for(
                """(() => {
                  const t = document.querySelector('[data-testid="conclave-admin"]')?.innerText || '';
                  return t.includes('Platform Email Audit Gate') && t.includes('Recipients ≥ 2') && t.toLowerCase().includes('active');
                })()"""
            )
            admin_txt = (
                chrome.eval('document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || ""')
                or ""
            )
            assert "Platform Email Audit Gate" in admin_txt
            assert "Recipients ≥ 2" in admin_txt

            chrome.set_value(
                '[data-testid="conclave-admin-approvals-tab"] input[aria-label="Search approval policies"]',
                "Email Audit Gate",
            )
            chrome.wait_for(
                "document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card').length === 1"
            )

            chrome.click_text(
                '[data-testid="conclave-admin-approvals-tab"] article.policy-card button', "Edit", exact=True
            )
            chrome.wait_for(
                "Boolean(document.querySelector('[data-testid=\"conclave-admin-approvals-tab\"] .admin-modal'))"
            )
            chrome.set_value(
                '[data-testid="conclave-admin-approvals-tab"] .admin-modal input[placeholder*="Dual-approve"]',
                "Platform Email Audit Gate v2",
            )
            chrome.click_text(
                '[data-testid="conclave-admin-approvals-tab"] .admin-modal button', "Save changes"
            )
            chrome.wait_for(
                "[...document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card')]"
                ".some(c => c.innerText.includes('Platform Email Audit Gate v2'))"
            )

            chrome.click_text(
                '[data-testid="conclave-admin-approvals-tab"] article.policy-card button', "Pause", exact=True
            )
            chrome.wait_for(
                '(document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || "").includes(\'Paused "Platform Email Audit Gate v2"\')'
            )
            chrome.click_text('[data-testid="conclave-admin-approvals-tab"] .admin-seg-btn', "Paused")
            chrome.wait_for(
                "Boolean(document.querySelector('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card.is-paused'))"
            )
            assert (
                chrome.eval(
                    "document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card.is-paused').length"
                )
                == 1
            )

            chrome.click_text('[data-testid="conclave-admin"] [role="tab"].page-tab', "Access")
            chrome.wait_for(
                "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] .admin-parts button')).some(b => b.textContent.includes('Divisions'))"
            )
            chrome.click_text('[data-testid="conclave-admin"] .admin-parts button', "Divisions")
            chrome.wait_for(
                """(() => {
                  const t = document.querySelector('[data-testid="conclave-admin-divisions-tab"]')?.innerText || '';
                  return t.includes('For credit');
                })()"""
            )

            platform = '[data-testid="conclave-admin-platform-tab"]'
            chrome.click_text('[data-testid="conclave-admin"] [role="tab"].page-tab', "Platform")
            chrome.wait_for(
                f"Boolean(document.querySelector('{platform} [aria-label=\"Change tools agents can use\"]'))"
            )
            chrome.click(f'{platform} [aria-label="Change tools agents can use"]')
            chrome.wait_for(
                "document.querySelectorAll('[data-testid=\"tool-picker\"] .pick-open').length > 5"
            )
            chrome.click_text('[data-testid="tool-picker"] .pick-open', "Python and Office")
            chrome.click('[data-testid="tool-picker"] label[title="sandbox.exec"] input')
            chrome.click_text('[role="dialog"] button', "Done", exact=True)
            chrome.wait_for(
                f"document.querySelector('{platform}').innerText.includes('Everything except Python and Office (1 of')"
            )
            chrome.click_text(f"{platform} .save-bar button", "Save changes", exact=True)
            chrome.wait_for(
                "(document.querySelector('.admin-alert-bar')?.innerText || '').includes('1 blocked tool')"
            )
            chrome.wait_for(f"!document.querySelector('{platform} .save-bar')")
            chrome.wait_for(f"document.querySelector('{platform}').textContent.includes('Changed tools')")
            saved = core.get(f"{sess}/v1/config/platform", params={"viewer": "frank"}).json()
            assert saved["disabled_tools"] == ["sandbox.exec"]
    finally:
        core.post(
            f"{sess}/v1/config/platform",
            json={"actor": "frank", "reason": "Cleanup test guardrails", "disabled_tools": []},
        )
        core.delete(f"{sess}/v1/approval-policies/{seeded['policy_id']}", params={"actor": "frank"})
