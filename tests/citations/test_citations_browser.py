"""Headless Chrome check of what a reader does with a source number: see it, point at it, click it, land on the words."""

from __future__ import annotations

import io
import json
import os
import time
from pathlib import Path

import pytest
from docx import Document

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served
from tests.files.test_pdf_tables import statement
from tests.helpers import as_user, minimal_docx, minimal_pdf, minimal_pptx, minimal_xlsx

SHOTS = Path(os.environ["CITATION_SCREENSHOT_DIR"]) if os.environ.get("CITATION_SCREENSHOT_DIR") else None
FILLER = [
    f"Section {i}. The parties agree to the customary terms of notice, delivery and record keeping."
    for i in range(1, 40)
]


def schedule() -> bytes:
    """A Word file whose figure stands in a table, three pages in."""
    doc = Document()
    for p in FILLER * 2:
        doc.add_paragraph(p)
    table = doc.add_table(rows=0, cols=2)
    for cells in (
        ("Facility", "Commitment"),
        ("Term loan B", "$310.0 million"),
        ("Revolving facility", "$85.0 million"),
    ):
        for cell, words in zip(table.add_row().cells, cells, strict=True):
            cell.text = words
    for p in FILLER:
        doc.add_paragraph(p)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


FILES = {
    "memo.pdf": minimal_pdf(
        [
            "Northwind credit memo. Overview of the borrower.",
            "Net leverage stood at 4.1x at the end of March 2026.",
            "Appendix",
        ]
    ),
    "loans.pdf": statement("debt"),
    "agreement.docx": minimal_docx(
        [*FILLER, "The Cure Amount may not exceed $25.0 million in any fiscal year.", *FILLER]
    ),
    "model.xlsx": minimal_xlsx(
        {
            "Cover": [["Northwind model"], ["Prepared for committee"]],
            "Debt": [
                ["Facility", "Drawn", "Margin"],
                ["Term loan A", 85, "L+350"],
                ["Term loan B", 310, "L+450"],
                ["Revolver", 85, "L+375"],
            ],
        }
    ),
    "returns.xlsx": minimal_xlsx(
        {
            "Returns": [
                [None, None, "FY2025", "FY2026"],
                [None, "Gross return", 12.7, 14.1],
                [None, "Net return", 11.4, 12.7],
            ]
        }
    ),
    "rates.csv": b"Quarter,Coverage,Capex\nQ1 2026,2.4,12\nQ2 2026,2.9,17\nQ3 2026,3.3,21\n",
    "deck.pptx": minimal_pptx(
        ["Northwind lender update", "Customer churn fell to 6.2% in 2026", "Next steps"]
    ),
    "call-notes.txt": "\n\n".join(
        [*FILLER, "Management expects free cash flow of $48 million in 2027.", *FILLER]
    ).encode(),
    "schedule.docx": schedule(),
    "thesis.md": (
        "# Thesis\n\n"
        + "\n\n".join(FILLER)
        + "\n\n## View\n\nWe think **synergies of $12 million** are achievable by 2028.\n"
    ).encode(),
}
CLAIMS = [
    ("memo.pdf", "Net leverage stood", "Net leverage was 4.1x at the end of March 2026"),
    (
        "loans.pdf",
        "Senior Notes Maturity",
        "The Term Loan B has $400.0 million outstanding and matures in June 2031",
    ),
    ("agreement.docx", "Cure Amount exceed", "The cure amount is capped at $25.0 million a year"),
    ("model.xlsx", "Revolver Drawn", "The revolver is drawn by 85"),
    ("returns.xlsx", "Net return FY2026", "The net return was 12.7 in FY2026"),
    ("rates.csv", "Coverage Capex", "Coverage reached 2.9 in Q2 2026"),
    ("deck.pptx", "Customer churn", "Customer churn fell to 6.2%"),
    ("call-notes.txt", "free cash flow", "Management expects $48 million of free cash flow in 2027"),
    (
        "schedule.docx",
        "Revolving facility Commitment",
        "The revolving facility has a commitment of $85.0 million",
    ),
    ("thesis.md", "synergies achievable", "Synergies of $12 million look achievable by 2028"),
]


@pytest.fixture(scope="module")
def room(client, stack):
    core, sess = stack["core"], stack["session"]
    ana = as_user("ana")
    space = client.post(
        "/api/spaces", headers=ana, json={"kind": "private", "name": "Northwind review", "members": ["ben"]}
    ).json()["space_id"]
    arts = {}
    for name, content in FILES.items():
        up = client.post(
            f"/api/spaces/{space}/files",
            headers=ana,
            files={"file": (name, content)},
            data={"post_message": "false"},
        )
        assert up.status_code == 201, up.text
        arts[name] = up.json()["artifact_id"]
    task = core.post(
        f"{sess}/v1/tasks", json={"space_id": space, "requested_by": "ana", "agent_role": "lead"}
    ).json()["task_id"]
    label = core.post(f"{stack['policy']}/v1/labels:intern", json={"all_of": [], "any_of": []}).json()[
        "label_id"
    ]
    lines = []
    for name, query, claim in CLAIMS:
        found = core.post(f"{sess}/v1/tasks/{task}/room-files/search", json={"query": query, "k": 8}).json()[
            "items"
        ]
        hit = next((i for i in found if i["id"].startswith(arts[name])), None)
        assert hit, (name, found)
        lines.append(f"- {claim} `{hit['id']}`.")
    core.post(
        f"{sess}/v1/tasks/{task}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": label,
                    "object_ref": "exp-northwind",
                    "evidence": {
                        "kind": "sql_row",
                        "title": "Northwind exposure",
                        "fields": {"issuer": "Northwind Logistics", "exposure_usd": 72500000, "rating": "B+"},
                    },
                }
            ],
        },
    ).raise_for_status()
    lines.append("- Our exposure is $72.5 million `exp-northwind`.")
    text = "Northwind looks stable, with some room under its covenants.\n\n" + "\n".join(lines)
    message = core.post(f"{sess}/v1/tasks/{task}/deliver", json={"body": {"text": text}}).json()["message_id"]
    return {"space": space, "message": message, "arts": arts}


@pytest.fixture(scope="module")
def chrome(room):
    from edge_api.app import app as edge_app

    require_chrome()
    with (
        Served(edge_app, "edge-citations-chrome", session_scoped=True) as srv,
        ChromeSession(f"{srv.url}/", width=1440, height=900) as c,
    ):
        c.sign_in_dev("ana", url=f"{srv.url}/spaces/{room['space']}", theme="light", by_storage=True)
        c.room_url = f"{srv.url}/spaces/{room['space']}"
        c.wait_for("document.querySelectorAll('.md-ref').length > 7", timeout=15)
        yield c
        set_theme(c, "light")
        c.goto("about:blank")


def set_theme(c, theme):
    """Sets the reader's theme, and forgets the sources switch that a test may have used."""
    body = json.dumps({"theme": theme, "extras": {"show_citations": None}})
    headers = json.dumps({"Content-Type": "application/json", "X-Conclave-User": "ana"})
    status = c.eval(
        f"fetch('/api/preferences', {{method: 'PATCH', headers: {headers}, body: {body!r}}}).then((r) => r.status)"
    )
    assert status == 200


def shot(c, name):
    if SHOTS:
        time.sleep(0.4)
        c.screenshot(SHOTS / f"{name}.png")


def visit(c, url):
    c.eval("window.before = true")
    c.goto(url)
    c.wait_for("!window.before && document.readyState === 'complete'")


def number(c, n):
    c.eval(f"document.querySelectorAll('.feed .md-ref')[{n - 1}].scrollIntoView({{block: 'center'}})")
    c.eval(f"document.querySelectorAll('.feed .md-ref')[{n - 1}].click()")


DRAWER = "document.querySelector('[data-testid=\"conclave-artifact-drawer\"]')"
ON_SCREEN = f"""(r) => {{ const b = r.getBoundingClientRect(), d = {DRAWER}.getBoundingClientRect();
  return b.height > 0 && b.top >= d.top && b.bottom <= innerHeight + 1 && b.left >= d.left && b.right <= innerWidth + 1; }}"""
PAINTED = f"(() => {{ const r = [...(CSS.highlights.get('cited-words') || [])][0]; return r && ({ON_SCREEN})(r) && r.toString(); }})()"


def marked(selector):
    return f"(() => {{ const all = [...{DRAWER}.querySelectorAll({selector!r})]; return all.length > 0 && ({ON_SCREEN})(all[0]) && all.map((e) => e.textContent).join(''); }})()"


UNDER_MARKER = f"""(() => {{ const marks = [...{DRAWER}.querySelectorAll('.pdf-page > span[aria-hidden]')].map((m) => m.getBoundingClientRect());
  return [...{DRAWER}.querySelectorAll('.textLayer span')].filter((s) => {{ const b = s.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    return s.childElementCount === 0 && s.textContent.trim() && marks.some((m) => x > m.left && x < m.right && y > m.top && y < m.bottom); }}).map((s) => s.textContent).join(' '); }})()"""


LANDS = {
    "memo.pdf": (
        f"[...{DRAWER}.querySelectorAll('.pdf-page')].length > 0 && document.querySelector('input[aria-label*=\"age\"]').value",
        "2",
    ),
    "loans.pdf": (UNDER_MARKER, "Term Loan B $ 400.0 S+325 June 2031"),
    "agreement.docx": (PAINTED, "The Cure Amount may not exceed $25.0 million in any fiscal year."),
    "schedule.docx": (PAINTED, "Revolving facility$85.0 million"),
    "rates.csv": (marked("td.is-cited-cell"), "2.9"),
    "call-notes.txt": (
        marked("mark[data-cite-hit]"),
        "Management expects free cash flow of $48 million in 2027.",
    ),
    "thesis.md": (marked("mark[data-cite-hit]"), "We think synergies of $12 million are achievable by 2028."),
    "model.xlsx": (f"{DRAWER}.querySelector('.formula-cell')?.title", "Debt, B4"),
    "returns.xlsx": (f"{DRAWER}.querySelector('.formula-cell')?.title", "Returns, D3"),
    "deck.pptx": (f"({DRAWER}.innerText.match(/(\\d) \\/ 3/) || [])[1]", "2"),
}


def test_a_number_opens_the_file_at_the_words_it_rests_on(chrome, room):
    shot(chrome, "00-answer")
    for name in [*FILES, "memo.pdf", "agreement.docx"]:
        n = [c[0] for c in CLAIMS].index(name) + 1
        number(chrome, n)
        chrome.wait_for(f"{DRAWER}?.innerText.includes({name!r})", desc=name)
        script, words = LANDS[name]
        chrome.wait_until(
            lambda s=script, w=words: " ".join(str(chrome.eval(s) or "").split()) == w,
            timeout=20,
            msg=f"{words!r} marked in {name}",
        )
        shot(chrome, f"{n:02d}-{name}")


def test_a_second_click_goes_back_to_the_words(chrome):
    """After reading on, the same number brings the reader back."""
    n = [c[0] for c in CLAIMS].index("thesis.md") + 1
    script, words = LANDS["thesis.md"]
    number(chrome, n)
    chrome.wait_for(script, desc="marked words")
    chrome.eval(f"{DRAWER}.querySelector('mark[data-cite-hit]').closest('[style*=overflow]').scrollTop = 0")
    chrome.wait_for(f"!{script}", desc="scrolled away")
    number(chrome, n)
    assert chrome.wait_for(script, desc="marked words again") == words


def test_a_click_before_the_files_are_listed_still_opens_the_file(chrome):
    """Answers show first; the list of files comes later, here a good deal later."""
    slow = """{ const real = window.fetch; window.fetch = async (u, o) => {
      if (/\\/api\\/spaces\\/[^/]+\\/artifacts(\\?|$)/.test(String(u?.url ?? u))) { window.askedForFiles = true; await new Promise((r) => setTimeout(r, 1500)); }
      return real(u, o); }; }"""
    added = chrome.cdp("Page.addScriptToEvaluateOnNewDocument", {"source": slow})["identifier"]
    try:
        visit(chrome, chrome.room_url)
        chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")
        number(chrome, 1)
        chrome.wait_for(f"{DRAWER}?.innerText.includes('memo.pdf')")
        assert chrome.eval("window.askedForFiles") is True
        assert not chrome.eval("document.querySelector('[data-testid=\"conclave-citation-drawer\"]')")
    finally:
        chrome.cdp("Page.removeScriptToEvaluateOnNewDocument", {"identifier": added})
    visit(chrome, chrome.room_url)
    chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")


THREAD = "document.querySelector('[data-testid=\"conclave-thread-drawer\"]')"


def test_closing_a_source_goes_back_to_the_thread_it_was_opened_from(chrome):
    visit(chrome, chrome.room_url)
    chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")
    close = f"{DRAWER}.querySelector('[aria-label=\"Close artifact drawer\"]').click()"

    def open_from_thread():
        chrome.wait_for(
            f"{THREAD}?.querySelectorAll('.md-ref').length > 0 && !/art_/.test({THREAD}.innerText)",
            desc="the thread",
        )
        chrome.eval(f"{THREAD}.querySelectorAll('.md-ref')[0].click()")
        chrome.wait_for(f"{DRAWER}?.innerText.includes('memo.pdf')", desc="the file")

    chrome.eval("document.querySelector('.feed .ai-act-btn[title^=Reply]').click()")
    open_from_thread()
    chrome.eval(close)
    open_from_thread()
    number(chrome, [c[0] for c in CLAIMS].index("agreement.docx") + 1)
    chrome.wait_for(f"{DRAWER}?.innerText.includes('agreement.docx')")
    chrome.eval(close)
    chrome.wait_for(f"!{DRAWER}")
    time.sleep(0.5)
    assert not chrome.eval(f"Boolean({THREAD})")
    chrome.eval("document.querySelector('.feed .ai-act-btn[title^=Reply]').click()")
    open_from_thread()
    chrome.eval("history.back()")
    chrome.wait_for(f"!{DRAWER}?.innerText.includes('memo.pdf')")
    number(chrome, [c[0] for c in CLAIMS].index("agreement.docx") + 1)
    chrome.wait_for(f"{DRAWER}?.innerText.includes('agreement.docx')")
    chrome.eval(close)
    chrome.wait_for(f"!{DRAWER}")
    time.sleep(0.5)
    assert not chrome.eval(f"Boolean({THREAD})")


def test_a_slow_source_never_replaces_what_was_opened_since(chrome):
    slow = """{ const real = window.fetch; window.fetch = async (u, o) => {
      if (/\\/api\\/citation/.test(String(u?.url ?? u))) { window.askedForSource = true; await new Promise((r) => setTimeout(r, 1500)); window.sourceCame = true; }
      return real(u, o); }; }"""
    added = chrome.cdp("Page.addScriptToEvaluateOnNewDocument", {"source": slow})["identifier"]
    try:
        visit(chrome, chrome.room_url)
        chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")
        number(chrome, 1)
        chrome.wait_for("window.askedForSource")
        chrome.eval("document.querySelector('.feed .ai-act-btn[title^=Reply]').click()")
        chrome.wait_for(f"{THREAD} && window.sourceCame")
        time.sleep(1)
        assert chrome.eval(f"Boolean({THREAD}) && !{DRAWER}")
    finally:
        chrome.cdp("Page.removeScriptToEvaluateOnNewDocument", {"identifier": added})
    visit(chrome, chrome.room_url)
    chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")


def test_a_record_opens_beside_the_answer_with_its_figure_marked(chrome):
    number(chrome, len(CLAIMS) + 1)
    chrome.wait_for(
        "document.querySelector('[data-testid=\"conclave-citation-drawer\"] mark')?.textContent === '72,500,000'"
    )
    shot(chrome, "08-row")
    chrome.key("Escape")
    chrome.wait_for("!document.querySelector('[data-testid=\"conclave-citation-drawer\"]')")


def test_pointing_at_a_number_shows_the_words(chrome):
    time.sleep(0.5)
    box = chrome.eval(
        "(() => { const b = document.querySelectorAll('.feed .md-ref')[2].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()"
    )
    for off in (40, 1, 0, 1, 0, 1, 0, 1, 0, 1):
        chrome.mouse("mouseMoved", box[0] + off, box[1], button="none", buttons=0, click_count=0)
        time.sleep(0.12)
    shot(chrome, "09-peek")
    chrome.wait_for(
        "document.querySelector('[data-testid=\"cite-peek\"] mark')?.textContent.includes('Cure Amount may not exceed $25.0 million')"
    )
    shot(chrome, "09-peek")
    chrome.mouse("mouseMoved", 700, 20, button="none", buttons=0, click_count=0)


def test_nothing_asks_the_reader_to_check_the_answer(chrome):
    page = chrome.eval("document.body.innerText")
    assert not any(
        words in page for words in ("Check this answer", "Verify", "Needs review", "Not checked", "art_")
    )


def test_a_person_can_turn_the_numbers_off(chrome):
    visit(chrome, chrome.room_url.split("/spaces/")[0] + "/preferences")
    find = "[...document.querySelectorAll('.set-row')].find((r) => r.textContent.includes('Show sources in answers'))?.querySelector('input:enabled')"
    chrome.wait_for(f"{find}?.checked === true", desc="on by default")
    shot(chrome, "10-preferences")
    chrome.eval(f"{find}.click()")
    chrome.wait_for(f"{find}?.checked === false")
    time.sleep(1)
    visit(chrome, chrome.room_url)
    chrome.wait_for(
        "document.querySelector('.feed')?.innerText.includes('Net leverage was 4.1x at the end of March 2026.')"
    )
    assert (
        chrome.eval("document.querySelectorAll('.feed .md-ref, [data-testid=\"conclave-sources\"]').length")
        == 0
    )
    shot(chrome, "11-off")
    visit(chrome, chrome.room_url.split("/spaces/")[0] + "/preferences")
    chrome.wait_for(f"{find}?.checked === false")
    chrome.eval(f"{find}.click()")
    chrome.wait_for(f"{find}?.checked === true")
    time.sleep(1)
    visit(chrome, chrome.room_url)
    chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")


def test_on_a_phone(chrome):
    chrome.set_viewport(390, 844, mobile=True)
    try:
        visit(chrome, chrome.room_url)
        chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")
        shot(chrome, "12-phone")
        number(chrome, 1)
        chrome.wait_for(f"{DRAWER}?.innerText.includes('memo.pdf')")
        assert chrome.overflow_px() == 0
        time.sleep(1)
        shot(chrome, "13-phone-file")
    finally:
        chrome.set_viewport(1440, 900)


def test_in_the_dark(chrome):
    set_theme(chrome, "dark")
    visit(chrome, chrome.room_url)
    chrome.wait_for(f"document.querySelectorAll('.feed .md-ref').length === {len(CLAIMS) + 1}")
    for name in ("thesis.md", "agreement.docx", "model.xlsx", "schedule.docx"):
        number(chrome, [c[0] for c in CLAIMS].index(name) + 1)
        chrome.wait_for(f"{DRAWER}?.innerText.includes({name!r})")
        chrome.wait_for(LANDS[name][0], timeout=20)
        time.sleep(0.8)
        shot(chrome, f"dark-{name}")
