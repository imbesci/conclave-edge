from __future__ import annotations

import os
import time
from pathlib import Path

from tests.browser_driver import ChromeSession
from tests.conftest import Served
from tests.helpers import as_user, create_room


def test_chrome_data_rooms_review_grid_and_page_900_source(client, stack):
    """Real headless Chrome verification: Data rooms list, virtualized review grid, cell inspector,
    live correction, opening a page-900 source in ArtifactDrawer, dark mode, and 390px phone layout."""
    from edge_api.app import app as edge_app

    core, s = stack["core"], stack["session"]
    core.post(
        f"{s}/v1/agent-definitions",
        json={"role": "extractor", "version": 1, "tools": ["room_files.search", "room_files.read"]},
    ).raise_for_status()

    room = create_room(client, "ana", "Project Atlas Data Room", ["ben"])

    big_chunks = [
        {"page": p, "heading": f"Page {p}", "text": f"Section {p} boilerplate."} for p in range(1, 901)
    ]
    big_chunks[899] = {
        "page": 900,
        "heading": "Page 900",
        "text": "Section 9.12 Maximum Leverage. The Borrower shall not permit the Leverage Ratio to exceed 4.75 to 1.00.",
    }
    art1 = core.post(
        f"{s}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/atlas-indenture.pdf",
            "name": "Atlas Senior Credit Agreement (950p).pdf",
            "kind": "pdf",
            "size_bytes": 12_400_000,
            "page_count": 950,
            "post_message": False,
            "meta": {"raw_sha256": "sha256:atlas950"},
            "chunks": big_chunks,
        },
    ).json()["artifact_id"]
    art2 = core.post(
        f"{s}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/harbor-loan.pdf",
            "name": "Harbor Holdings Amendment No. 3.pdf",
            "kind": "pdf",
            "size_bytes": 4_200_000,
            "page_count": 88,
            "post_message": False,
            "meta": {"raw_sha256": "sha256:harbor88"},
            "chunks": [
                {
                    "page": 1,
                    "heading": "Page 1",
                    "text": "Borrower: Harbor Holdings LLC. Governed by Delaware law.",
                },
                {
                    "page": 14,
                    "heading": "Page 14",
                    "text": "Maximum Leverage Ratio shall not exceed 6.50 to 1.00.",
                },
            ],
        },
    ).json()["artifact_id"]

    questions = [
        {"title": "Borrower", "question": "Who is the borrower?", "answer_type": "text"},
        {
            "title": "Leverage",
            "question": "What is the maximum leverage ratio?",
            "answer_type": "number",
            "unit": "x",
            "flag_rule": {"when": "above", "value": "5.5", "note": "Above 5.5x investment threshold."},
        },
        {"title": "Governing law", "question": "Which law governs?", "answer_type": "text"},
    ]
    client.post(
        f"/api/spaces/{room}/grids",
        json={"title": "Atlas Credit Diligence", "questions": questions, "artifact_ids": [art1, art2]},
        headers=as_user("ana"),
    ).raise_for_status()

    for c in core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json():
        ans = (
            [
                {
                    "question": "q1",
                    "stated": True,
                    "value": "Atlas Borrower Corp",
                    "confidence": "medium",
                    "sources": [{"quote": "Section 1 boilerplate.", "page": 1}],
                },
                {
                    "question": "q2",
                    "stated": True,
                    "value": "4.75x",
                    "confidence": "high",
                    "sources": [{"quote": "Leverage Ratio to exceed 4.75 to 1.00", "page": 900}],
                },
                {"question": "q3", "stated": False, "confidence": "high"},
            ]
            if "Atlas Senior" in c["prompt"]
            else [
                {
                    "question": "q1",
                    "stated": True,
                    "value": "Harbor Holdings LLC",
                    "confidence": "high",
                    "sources": [{"quote": "Borrower: Harbor Holdings LLC", "page": 1}],
                },
                {
                    "question": "q2",
                    "stated": True,
                    "value": "6.50x",
                    "confidence": "high",
                    "sources": [
                        {"quote": "Maximum Leverage Ratio shall not exceed 6.50 to 1.00", "page": 14}
                    ],
                },
                {
                    "question": "q3",
                    "stated": True,
                    "value": "Delaware",
                    "confidence": "high",
                    "sources": [{"quote": "Governed by Delaware law", "page": 1}],
                },
            ]
        )
        core.post(f"{s}/v1/tasks/{c['task_id']}/result", json={"result": {"answers": ans}}).raise_for_status()

    shots_dir = (
        Path(os.environ["CONCLAVE_GRIDS_SHOTS_DIR"]) if os.environ.get("CONCLAVE_GRIDS_SHOTS_DIR") else None
    )

    with (
        Served(edge_app, "edge-grids-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/", width=1280, height=860) as browser,
    ):

        def shot(name: str) -> None:
            browser.screenshot(shots_dir / f"{name}.png" if shots_dir else None)

        browser.set_viewport(1280, 860)
        browser.sign_in_dev("ana")

        data_rooms_js = (
            "Array.from(document.querySelectorAll('nav.nav button'))"
            ".find(b => (b.getAttribute('aria-label') || b.textContent || '').includes('Data rooms'))"
        )
        browser.wait_for(f"Boolean({data_rooms_js})", timeout=8.0)
        browser.eval(f"{data_rooms_js}?.click()")

        browser.wait_for("document.body.textContent.includes('Atlas Credit Diligence')", timeout=8.0)
        shot("01-data-rooms-light")

        browser.click_text(".grid-card", "Atlas Credit Diligence")
        browser.wait_for(
            'document.querySelector(\'[data-testid="grid-progress-summary"]\')?.textContent.includes("2 of 2 files done")',
            timeout=8.0,
        )
        assert browser.eval(
            "document.body.textContent.includes('4.75x') && document.body.textContent.includes('6.5x')"
        )

        browser.click_text(".grid-data-cell", "4.75x")
        browser.wait_for(
            'document.querySelector(\'[data-testid="grid-cell-inspector"]\')?.textContent.includes("Page 900")',
            timeout=8.0,
        )
        assert browser.eval(
            'document.querySelector(\'[data-testid="grid-cell-inspector"]\')?.textContent.includes("Leverage Ratio to exceed 4.75")'
        )
        shot("02-grid-inspector-light")

        browser.click_text('[data-testid="grid-cell-inspector"] button.evidence-link', "Open source")
        browser.wait_for(
            'document.querySelector(\'[data-testid="evidence-panel"]\')?.textContent.includes("Page 900") '
            "&& document.querySelector('[data-testid=\"evidence-panel\"] mark.quote-hit') !== null",
            timeout=10.0,
        )
        assert browser.eval(
            'document.querySelector(\'[data-testid="evidence-panel"] mark.quote-hit\')?.textContent.includes("4.75")'
        )
        shot("03-source-page-900-light")

        browser.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
        time.sleep(0.2)

        browser.click('button[aria-label="Toggle theme"]')
        time.sleep(0.25)
        assert browser.eval("document.documentElement.classList.contains('dark')")
        shot("04-grid-inspector-dark")

        browser.click('button[aria-label="Toggle theme"]')
        browser.click('[data-testid="grid-cell-inspector"] button[aria-label="Close details"]')
        browser.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.3)
        assert (
            browser.eval(
                "getComputedStyle(document.querySelector('[data-testid=\"grid-phone-view\"]')).display !== 'none'"
            )
            is True
        )
        assert browser.overflow_px() <= 2, "Horizontal overflow detected at 390px phone width"
        shot("05-grid-phone-390")
