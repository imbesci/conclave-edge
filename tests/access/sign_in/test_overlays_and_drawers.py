from __future__ import annotations

import time

import pytest

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served
from tests.helpers import as_user


def test_mobile_overlay_zindex_skills_head_and_lineage_button(client, stack):
    """Pass 1 Opus 5.6 UI regressions at real phone viewport (390x844):
    - HIGH-4: `.overlay` (Lineage / Diff / Re-auth) stacks ABOVE `.drawer.artifact-drawer` (z-index 60 > 52).
    - MEDIUM-3: `conclave-skills-view .page-head` does not collapse to 42px or overlap the search/filter bar.
    - MEDIUM-4: `Lineage` button renders on restricted/released assistant turns with zero sources/artifacts.
    - LOW: Mobile `.ai-act-btn` touch targets >= 30px and resizing > 960px auto-closes mobile nav & scrim."""
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_falcon = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["deal-falcon"], "any_of": []}).json()[
        "label_id"
    ]
    sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Mobile Audit Room", "created_by": "ana", "members": ["ana"]},
    ).json()
    sid = sp["space_id"]
    core.post(
        f"{sess}/v1/spaces/{sid}/messages",
        json={
            "author": "agent:lead",
            "kind": "agent",
            "label_ids": [lbl_falcon],
            "body": {"text": "RESTRICTED-FOLLOWUP-NO-SOURCES", "released": True, "no_reshare": True},
        },
    ).raise_for_status()
    art_res = client.post(
        f"/api/spaces/{sid}/files",
        headers=as_user("ana"),
        files={"file": ("mobile-audit.md", b"# Mobile Audit\nTesting overlay stacking.", "text/markdown")},
    )
    assert art_res.status_code == 201, art_res.text

    with (
        Served(edge_app, "edge-mobile-audit") as edge_srv,
        ChromeSession("about:blank", width=390, height=844, mobile=True) as chrome,
    ):
        chrome.goto(f"{edge_srv.url}/")
        chrome.sign_in_dev("ana")

        chrome.wait_for("Boolean(document.querySelector('.mobile-menu-btn'))")
        chrome.click(".mobile-menu-btn")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Mobile Audit Room'))"
        )
        chrome.click_text("nav.nav button.ri", "Mobile Audit Room")
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('RESTRICTED-FOLLOWUP-NO-SOURCES')"
        )

        btn_check = chrome.eval(
            """(() => {
              const btns = Array.from(document.querySelectorAll('button.ai-act-btn'));
              const lin = Array.from(document.querySelectorAll('.menu-item')).find(b => b.textContent.trim() === 'See how it was made');
              return {
                hasLineage: Boolean(lin),
                minHeight: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : 0,
              };
            })()"""
        )
        assert btn_check["hasLineage"] is True, (
            f"MEDIUM-4 failed: Lineage button missing on restricted/released turn: {btn_check}"
        )
        assert btn_check["minHeight"] >= 30, f"LOW touch target height too small: {btn_check}"

        chrome.click(".aside-toggle-btn")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-aside\"] button')).some(b => b.textContent.includes('mobile-audit.md'))"
        )
        chrome.click_text('[data-testid="conclave-aside"] button', "mobile-audit.md")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.drawer.artifact-drawer .menu-item')).some(b => b.textContent.trim() === 'See how it was made')"
        )
        chrome.click_text(".drawer.artifact-drawer .menu-item", "See how it was made", exact=True)
        chrome.wait_for("Boolean(document.querySelector('.overlay .dialog'))")
        stack_check = chrome.eval(
            """(() => {
              const ov = document.querySelector('.overlay');
              const dlg = document.querySelector('.overlay .dialog');
              const dr = document.querySelector('.drawer.artifact-drawer');
              const r = dlg.getBoundingClientRect();
              const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return {
                ovZ: Number(getComputedStyle(ov).zIndex),
                drZ: Number(getComputedStyle(dr).zIndex),
                topInsideOverlay: Boolean(topEl && ov.contains(topEl)),
              };
            })()"""
        )
        assert stack_check["ovZ"] > stack_check["drZ"], f"HIGH-4 z-index regression: {stack_check}"
        assert stack_check["topInsideOverlay"] is True, f"HIGH-4 dialog covered by drawer: {stack_check}"

        chrome.click(".overlay")
        chrome.click('.drawer.artifact-drawer button[aria-label="Close artifact drawer"]')
        chrome.click(".mobile-menu-btn")
        chrome.wait_for("Boolean(document.querySelector('nav.nav.mobile-open'))")
        nav_focus = chrome.eval(
            """(() => {
              const nav = document.querySelector('nav.nav');
              return { role: nav?.getAttribute('role'), focusedInside: Boolean(nav && nav.contains(document.activeElement)) };
            })()"""
        )
        assert nav_focus["role"] == "dialog"
        assert nav_focus["focusedInside"] is True, (
            f"Pass2-LOW-1 focus did not enter Spaces drawer: {nav_focus}"
        )
        chrome.set_viewport(1024, 768, mobile=False)
        chrome.wait_for(
            "!document.querySelector('.mobile-nav-scrim')", timeout=3.0, desc="mobile-nav-scrim auto-closes"
        )
        assert chrome.eval("Boolean(document.querySelector('.mobile-nav-scrim'))") is False

        chrome.set_viewport(390, 844, mobile=True)
        chrome.wait_for("Boolean(document.querySelector('.mobile-menu-btn'))")
        chrome.click(".mobile-menu-btn")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Automations'))"
        )
        chrome.click_text("nav.nav button.ri", "Automations")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.includes('Skills'))"
        )
        chrome.click_text(".page-tab", "Skills")
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"conclave-skills-view\"] .page-head')"
            ' && document.querySelector(\'[data-testid="conclave-skills-view"] input[aria-label="Search skills"]\'))'
        )
        skills_geom = chrome.eval(
            """(() => {
              const h = document.querySelector('[data-testid="conclave-skills-view"] .page-head').getBoundingClientRect();
              const inp = document.querySelector('[data-testid="conclave-skills-view"] input[aria-label="Search skills"]').getBoundingClientRect();
              return { headHeight: h.height, headBottom: h.bottom, inputTop: inp.top };
            })()"""
        )
        assert skills_geom["headBottom"] <= skills_geom["inputTop"] + 1, (
            f"MEDIUM-3 Skills header overlaps filters: {skills_geom}"
        )


def test_share_drawer_survives_poll_and_uncached_admin_tabs(client, stack):
    """Pass 3 Opus 5.6 regressions in real headless Chrome:
    - HIGH-1: Share drawer keeps chosen room & compliance release draft across 5s background space polling.
    - MEDIUM-1: Division admin (`ana`) opening Admin uncached saves a division approval rule without tier corruption.
    - MEDIUM-2: Dual platform+division admin saving a Firmwide playbook keeps `division_id = None`."""
    from edge_api.app import app as edge_app

    require_chrome()

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_pub = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["research"], "any_of": []}).json()[
        "label_id"
    ]
    lbl_falcon = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["deal-falcon"], "any_of": []}).json()[
        "label_id"
    ]

    src_sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Share Stability Src", "created_by": "ana", "members": ["ana"]},
    ).json()["space_id"]
    gamma_sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "private", "name": "Gamma Target Room", "created_by": "ana", "members": ["ana", "ben"]},
    ).json()["space_id"]
    t_pub = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": src_sp, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{t_pub}/reads",
        json={"server": "docs", "items": [{"label_id": lbl_pub, "object_ref": "doc-pub-share"}]},
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{t_pub}/deliver",
        json={"body": {"text": "SHAREABLE-GAMMA-PAYLOAD"}},
    ).raise_for_status()

    t_falc = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": src_sp, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{t_falc}/reads",
        json={"server": "docs", "items": [{"label_id": lbl_falcon, "object_ref": "doc-falcon-share"}]},
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{t_falc}/deliver",
        json={"body": {"text": "FALCON-BLOCKED-PAYLOAD"}},
    ).raise_for_status()

    core.post(
        f"{sess}/v1/roles",
        json={"principal_id": "frank", "role": "division_admin", "scope_id": "credit"},
    ).raise_for_status()

    with (
        Served(edge_app, "edge-pass3-chrome") as edge_srv,
        ChromeSession(edge_srv.url, width=1280, height=800) as chrome,
    ):
        chrome.sign_in_dev("ana")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
        )
        chrome.click_text("nav.nav button.ri", "Admin config")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] button')).some(b => b.textContent.includes('New approval rule'))"
        )
        chrome.click_text('[data-testid="conclave-admin-approvals-tab"] button', "New approval rule")
        chrome.wait_for(
            'Boolean(document.querySelector(\'[data-testid="conclave-admin-approvals-tab"] input[placeholder*="Dual-approve"]\'))'
        )
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] .admin-modal select option')).some(o => o.value === 'credit')"
        )
        chrome.set_value(
            '[data-testid="conclave-admin-approvals-tab"] input[placeholder*="Dual-approve"]',
            "Uncached Div Rule Pass3",
        )
        time.sleep(0.1)
        chrome.click_text('[data-testid="conclave-admin-approvals-tab"] button', "Save approval rule")

        def _rule_saved_or_tier_bug():
            txt = (
                chrome.eval('document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || ""')
                or ""
            )
            if "platform_admin role required" in txt:
                pytest.fail("MEDIUM-1 regression: division admin POSTed owner_tier='platform'!")
            return "Approval rule saved" in txt

        chrome.wait_until(_rule_saved_or_tier_bug, msg="MEDIUM-1: Division admin approval rule saved")

        chrome.click_text("nav.nav button.ri", "Share Stability Src")
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('SHAREABLE-GAMMA-PAYLOAD')"
        )
        chrome.eval(
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('SHAREABLE-GAMMA-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()"""
        )
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] label.share-opt')).some(l => l.textContent.includes('Gamma Target Room'))"
        )
        chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()"""
        )
        time.sleep(5.8)
        still_gamma = chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              return Boolean(lbl && lbl.querySelector('input')?.checked);
            })()"""
        )
        assert still_gamma is True, "HIGH-1 regression: Share drawer target reset on 5s poll!"
        chrome.click_text('[data-testid="conclave-share-drawer"] button[type=submit]', "Share", exact=True)
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"conclave-share-drawer\"]')?.innerText || \"\").includes('Shared to Gamma Target Room')"
        )
        gamma_msgs = core.get(f"{sess}/v1/spaces/{gamma_sp}/messages", params={"viewer": "ana"}).json()
        assert any("SHAREABLE-GAMMA-PAYLOAD" in str(m.get("body", {}).get("text", "")) for m in gamma_msgs)

        chrome.click('[data-testid="conclave-share-drawer"] button[aria-label="Close"]')
        chrome.eval(
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('FALCON-BLOCKED-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()"""
        )
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] label.share-opt')).some(l => l.textContent.includes('Gamma Target Room'))"
        )
        chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()"""
        )
        chrome.click_text('[data-testid="conclave-share-drawer"] button[type=submit]', "Share", exact=True)
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button')).some(b => b.textContent.includes('Request compliance release'))",
            desc="Request compliance release button on blocked share",
        )
        chrome.click_text('[data-testid="conclave-share-drawer"] button', "Request compliance release")
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"conclave-share-drawer\"] textarea.field-area'))"
        )
        chrome.set_value(
            '[data-testid="conclave-share-drawer"] textarea.field-area',
            "REDACTED-RELEASE-DRAFT-SURVIVES-POLL",
        )
        assert (
            chrome.eval(
                'document.querySelector(\'[data-testid="conclave-share-drawer"] textarea.field-area\')?.value || ""'
            )
            == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL"
        )
        time.sleep(5.8)
        kept_draft = chrome.eval(
            'document.querySelector(\'[data-testid="conclave-share-drawer"] textarea.field-area\')?.value || ""'
        )
        assert kept_draft == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL", (
            f"HIGH-1 regression: release draft wiped by 5s poll: {kept_draft!r}"
        )

        chrome.click_text(".me button", "Switch")
        chrome.sign_in_dev("frank")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
        )
        chrome.click_text("nav.nav button.ri", "Admin config")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] .admin-parts button')).some(b => b.textContent.includes('Playbooks'))"
        )
        chrome.click_text('[data-testid="conclave-admin"] .admin-parts button', "Playbooks")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] button')).some(b => b.textContent.includes('New playbook'))"
        )
        chrome.click_text('[data-testid="conclave-admin-playbooks-tab"] button', "New playbook")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] .admin-modal select option')).some(o => o.textContent.trim() === 'Firmwide')"
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="morning-brief"]',
            "firmwide-pass3",
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="Morning Brief"]',
            "Firmwide Pass3 Brief",
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal textarea.field-area',
            "Summarize firmwide risk for {input}.",
        )
        chrome.eval(
            """(() => {
              const modal = document.querySelector('[data-testid="conclave-admin-playbooks-tab"] .admin-modal');
              const divSel = Array.from(modal.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.textContent.trim() === 'Firmwide'));
              const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (setter) setter.call(divSel, '');
              else divSel.value = '';
              divSel.dispatchEvent(new Event('change', { bubbles: true }));
            })()"""
        )
        time.sleep(0.2)
        chrome.click_text('[data-testid="conclave-admin-playbooks-tab"] button', "Save playbook")
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || \"\").includes('Playbook saved')"
        )
        pbs = core.get(f"{sess}/v1/playbooks", params={"viewer": "frank"}).json()
        fw = next((p for p in pbs if p["slug"] == "firmwide-pass3"), None)
        assert fw is not None, "MEDIUM-2: Firmwide playbook was not saved"
        assert fw["division_id"] is None, (
            f"MEDIUM-2 regression: Firmwide playbook saved under division {fw['division_id']!r}!"
        )
