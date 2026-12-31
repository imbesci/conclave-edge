from __future__ import annotations

import json
import time
from typing import Any

from fastapi import FastAPI, Request, Response

from tests.browser_driver import ChromeSession
from tests.pages.browser.helpers import (
    MockAppServer,
    _clone_scenario,
    _focus_select,
    _json_getter,
    _mount_empty_gets,
    _register_space_stubs,
    _sample_scenario_detail,
    _type_text,
    _wait_click_text,
)


def _two_page_pdf() -> bytes:
    """Two landscape pages of 400 x 200 points; the first has a black box over its lower right quarter."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << >> >>",
        b"<< /Length 23 >>\nstream\n200 0 200 100 re f    \nendstream",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 6 0 R /Resources << >> >>",
        b"<< /Length 1 >>\nstream\n \nendstream",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, start)


def test_mark_a_region_on_the_drawn_page_and_keep_the_typed_comment():
    """A70: a region is a place on the page itself. A57: Escape doesn't close the document while a comment is being typed."""
    posted: list[dict[str, Any]] = []
    artifact = {
        "artifact_id": "art_pdf",
        "space_id": "spc_deal",
        "epoch": 1,
        "label_ids": [],
        "kind": "pdf",
        "name": "terms.pdf",
        "size_bytes": 900,
        "version": 1,
        "created_by": "ana",
        "created_at": "2026-12-24T10:00:00Z",
    }

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)
        app.add_api_route(
            "/api/spaces/spc_deal/messages/page",
            _json_getter({"messages": [], "older": None, "newer": None}),
            methods=["GET"],
        )
        _mount_empty_gets(
            app,
            "/api/spaces/spc_deal/messages",
            "/api/spaces/spc_deal/artifacts/art_pdf/comments",
            "/api/spaces/spc_deal/artifacts/art_pdf/reviews",
        )
        app.add_api_route(
            "/api/spaces/spc_deal/artifacts/art_pdf",
            _json_getter({"artifact": artifact, "versions": [], "chunks": [], "comments": []}),
            methods=["GET"],
        )
        app.add_api_route(
            "/api/artifacts/art_pdf/content",
            lambda: Response(_two_page_pdf(), media_type="application/pdf"),
            methods=["GET"],
        )

        @app.post("/api/spaces/spc_deal/artifacts/art_pdf/comments")
        async def add(request: Request) -> dict[str, Any]:
            body = await request.json()
            posted.append(body)
            return {
                "comment_id": "cmt_1",
                "artifact_id": "art_pdf",
                "author": "ana",
                "author_name": "Ana Reyes",
                "status": "open",
                "created_at": "2026-12-24T10:05:00Z",
                **body,
            }

    canvas = "document.querySelector('.pdf-page canvas')"
    scroll = "document.querySelector('.pdf-doc-scroll')"
    offset = f"document.querySelector('[data-pdf-page=\"2\"]')?.getBoundingClientRect().top - {scroll}.getBoundingClientRect().top"
    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal/artifacts/art_pdf", by_storage=True)
        chrome.wait_for(f"{canvas}?.width > 100")
        chrome.set_value(".pdf-doc-page input", "2")
        chrome.wait_for(f"{scroll}.scrollTop > 0 || {scroll}.scrollHeight <= {scroll}.clientHeight")
        assert chrome.eval(offset) < chrome.eval(f"{scroll}.clientHeight")
        chrome.set_value(".pdf-doc-page input", "1")
        chrome.wait_for(f"{scroll}.scrollTop < 20")
        chrome.eval(
            """(() => { window.pageTops = new Set(); const look = () => {
                 window.pageTops.add(document.querySelector('.pdf-page')?.getBoundingClientRect().top); requestAnimationFrame(look); };
               look(); return true; })()"""
        )
        width = "document.querySelector('button[aria-label*=\"ark region\"]').offsetWidth"
        before = chrome.eval(width)
        _wait_click_text(chrome, "Mark region")
        time.sleep(0.4)
        assert chrome.eval(width) == before
        assert chrome.eval("window.pageTops.size") == 1, chrome.eval("[...window.pageTops]")
        chrome.wait_for(f"{canvas}?.width > 100 && Boolean(document.querySelector('.pdf-region-overlay'))")

        def dark(x: float, y: float) -> bool:
            return bool(
                chrome.eval(
                    f"""(() => {{ const c = {canvas}; const p = c.getContext('2d')
                        .getImageData(Math.floor(c.width * {x}), Math.floor(c.height * {y}), 1, 1).data;
                      return p[3] > 200 && p[0] < 40; }})()"""
                )
            )

        chrome.wait_for(f"Math.abs({canvas}.width / {canvas}.height - 2) < 0.02")
        ChromeSession.wait_until(
            lambda: dark(0.75, 0.75), timeout=5.0, msg="rendered black box on PDF canvas"
        )
        assert dark(0.75, 0.75) and not dark(0.25, 0.25)

        box = chrome.eval(
            "(() => { const r = document.querySelector('.pdf-page').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()"
        )
        chrome.drag(
            box[0] + box[2] * 0.5, box[1] + box[3] * 0.5, box[0] + box[2] * 0.9, box[1] + box[3] * 0.9
        )

        box_js = "[...document.querySelectorAll('textarea')].find(t => t.offsetParent && t.closest('.aside, .artifact-drawer, [role=dialog], aside'))"
        chrome.wait_for(f"Boolean({box_js})")
        chrome.eval(f"{box_js}.focus()")
        _type_text(chrome, "Check this figure")
        chrome.key("Escape")
        time.sleep(0.2)
        assert chrome.eval(f"{box_js}?.value") == "Check this figure"
        chrome.eval(f"{box_js}.form.requestSubmit()")
        ChromeSession.wait_until(lambda: bool(posted), timeout=5.0, interval=0.05, msg="region comment POST")
        assert posted and posted[0]["body"] == "Check this figure"
        anchor = posted[0]["anchor"]
        assert anchor["kind"] == "page" and anchor["page"] == 1
        for key, want in {"x": 0.5, "y": 0.5, "w": 0.4, "h": 0.4}.items():
            assert abs(anchor[key] - want) < 0.02, anchor


def test_saving_a_case_leaves_the_calculator_as_it_is():
    """A51: after "Save case" the page keeps the case that was just saved, without loading again or going back to Base case."""
    v1 = _sample_scenario_detail()
    v2 = _clone_scenario(v1, "scn_2", 2, cases=[{"name": "Stress", "values": {"leverage": 7}, "note": ""}])
    asked: list[str] = []

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/{sid}")
        def get_one(sid: str) -> dict[str, Any]:
            asked.append(sid)
            return v2 if sid == "scn_2" else v1

        @app.get("/api/spaces/spc_deal/scenarios")
        def list_scn() -> list[Any]:
            asked.append("list")
            return []

        app.add_api_route("/api/scenarios/scn_1/versions", lambda: v2, methods=["POST"])

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('[data-testid=scenario-view]'))")
        lever = "input[aria-label*='Max Leverage'][inputmode='decimal'], #inp-leverage, #sc-inp-leverage"
        chrome.wait_for("document.body.innerText.includes('Max Leverage')")
        field = chrome.eval(
            "[...document.querySelectorAll('input[inputmode=decimal]')].map(e => e.id || e.getAttribute('aria-label'))[0]"
        )
        assert field, lever
        sel = f"[id={json.dumps(field)}], [aria-label={json.dumps(field)}]"
        _focus_select(chrome, sel)
        _type_text(chrome, "7")
        chrome.wait_for("document.body.innerText.includes('14')")
        _wait_click_text(chrome, "Save case")
        chrome.wait_for("Boolean(document.querySelector('[role=dialog] input'))")
        chrome.set_value("[role=dialog] input", "Stress")
        asked.clear()
        chrome.eval("document.querySelector('[role=dialog] input').focus()")
        chrome.eval(
            "[...document.querySelectorAll('[role=dialog] button')].find(b => /^save/i.test(b.innerText.trim())).click()"
        )
        chrome.wait_for("location.pathname === '/scenarios/scn_2'")
        time.sleep(0.4)
        assert asked == ["list"], asked
        assert chrome.eval(f"document.querySelector({json.dumps(sel)}).value") == "7"
