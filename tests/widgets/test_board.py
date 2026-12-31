"""The home page: widgets that read with the person's own access, and the page people land on."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served

SECTORS = [
    ("Energy", 82.5, 100),
    ("Healthcare", 61, 90),
    ("Software", 47.25, 50),
    ("Real estate", 30, 80),
    ("Retail", 12, 40),
]
SPEC = {
    "type": "data",
    "block": "bar",
    "value": "total",
    "query": {
        "kind": "exposure",
        "measures": [{"name": "total", "op": "sum", "field": "exposure"}],
        "group_by": ["sector"],
    },
}


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def ok(res, status: int = 200):
    assert res.status_code == status, res.text
    return res.json()


def warehouse(args: dict) -> dict:
    """What store1 would answer, near enough to draw."""
    names = [m["name"] for m in args["measures"]]
    figure = {"total_exposure": 1, "total": 1, "total_limit": 2}

    def row(source: tuple, scale: float = 1) -> dict:
        r = {
            n: source[figure[n]] * scale if n in figure else round(source[1] / 7 * scale - 2, 2)
            for n in names
        }
        if args.get("ratios"):
            r["used"] = r["total_exposure"] / r["total_limit"]
        return r

    everything = ("All", sum(s[1] for s in SECTORS), sum(s[2] for s in SECTORS))
    if args.get("series_by"):
        return {
            "rows": [{"period": f"2026-{m:02d}-01", **row(everything, 0.7 + m / 40)} for m in range(1, 13)]
        }
    if args.get("group_by"):
        return {"rows": [{args["group_by"][0]: s[0], **row(s)} for s in SECTORS]}
    return {"rows": [row(everything)]}


@pytest.fixture
def data(stack):
    stack["agents_seen"]["widget_answer"] = warehouse
    yield stack
    stack["agents_seen"]["widget_answer"] = lambda _args: {"rows": []}


def test_a_widget_is_added_read_changed_and_removed(client, data):
    first = ok(client.get("/api/board", headers=as_("ben")))["widgets"]
    assert [w["title"] for w in first][:2] == ["For you", "Recent chats"]
    new = ok(client.post("/api/widgets", json={"title": "Sectors", "spec": SPEC}, headers=as_("ben")), 201)[
        "widget_id"
    ]
    board = ok(
        client.post("/api/board/refresh", json={"widget_ids": [new], "force": True}, headers=as_("ben"))
    )["widgets"]
    mine = next(w for w in board if w["widget_id"] == new)
    assert mine["rows"][0] == {"sector": "Energy", "total": 82.5} and not mine["due"]
    ok(client.patch(f"/api/widgets/{new}", json={"size": "l"}, headers=as_("ben")))
    ok(client.put("/api/board/order", json={"widget_ids": [new]}, headers=as_("ben")))
    top = ok(client.get("/api/board", headers=as_("ben")))["widgets"][0]
    assert (top["widget_id"], top["size"], top["rows"][0]["total"]) == (new, "l", 82.5)
    assert client.patch(f"/api/widgets/{new}", json={"size": "s"}, headers=as_("chloe")).status_code == 404
    assert client.delete("/api/widgets/not-one", headers=as_("ben")).status_code == 404
    ok(client.delete(f"/api/widgets/{new}", headers=as_("ben")))
    assert new not in [w["widget_id"] for w in ok(client.get("/api/board", headers=as_("ben")))["widgets"]]


def test_a_preview_is_shown_and_not_kept_and_code_is_not_a_widget(client, data):
    count = len(ok(client.get("/api/board", headers=as_("ben")))["widgets"])
    assert len(ok(client.post("/api/board/preview", json={"spec": SPEC}, headers=as_("ben")))["rows"]) == len(
        SECTORS
    )
    assert len(ok(client.get("/api/board", headers=as_("ben")))["widgets"]) == count
    for bad in ({**SPEC, "html": "<script>"}, {**SPEC, "query": {**SPEC["query"], "sql": "select 1"}}):
        assert (
            client.post("/api/widgets", json={"title": "x", "spec": bad}, headers=as_("ben")).status_code
            == 422
        )
        assert client.post("/api/board/preview", json={"spec": bad}, headers=as_("ben")).status_code == 422


def shot(chrome: ChromeSession, name: str) -> None:
    if folder := os.environ.get("CONCLAVE_SHOTS"):
        time.sleep(0.4)
        chrome.screenshot(Path(folder) / f"{name}.png")


def test_people_land_on_their_board_and_can_ask_and_add_from_it(client, data):
    require_chrome()
    from edge_api.app import app

    with Served(app, "edge") as srv, ChromeSession(f"{srv.url}/healthz", width=1360, height=1000) as chrome:
        chrome.wait_for("location.pathname === '/healthz'")
        chrome.eval("localStorage.setItem('conclave.user', 'chloe')")
        chrome.goto(f"{srv.url}/")
        chrome.wait_for("location.pathname === '/board'")
        chrome.wait_for("document.querySelectorAll('[data-testid=widget]').length === 8")
        chrome.wait_for("document.querySelector('[data-testid=board]')?.dataset.loading === 'false'")
        chrome.wait_for(
            "document.querySelector('[aria-label=\"Total exposure\"]').innerText.includes('232.75')"
        )
        chrome.wait_for("document.querySelector('[aria-label=\"Limit used\"]').innerText.includes('64.7%')")
        assert chrome.eval("document.querySelectorAll('.widget .recharts-bar-rectangle').length") >= len(
            SECTORS
        )
        shot(chrome, "board")

        chrome.click_text("button", "Add widget")
        chrome.wait_for("document.querySelectorAll('.widget-gallery button').length > 5")
        shot(chrome, "gallery")
        chrome.click_text(".widget-gallery button", "Build your own")
        chrome.wait_for("document.querySelectorAll('.widget-preview .recharts-bar-rectangle').length > 0")
        shot(chrome, "builder")
        chrome.set_value('input[placeholder^="Such as"]', "My sectors")
        chrome.click_text("button", "Add to Home")
        chrome.wait_for(
            "Boolean(document.querySelector('[aria-label=\"My sectors\"] .recharts-bar-rectangle'))"
        )
        fits = "[...document.querySelectorAll('.page-view, main')].filter(e => e.scrollWidth > e.clientWidth + 1).length === 0"
        chrome.wait_for(fits)

        chrome.eval("document.documentElement.classList.add('dark')")
        shot(chrome, "board-dark")
        chrome.eval("document.documentElement.classList.remove('dark')")
        chrome.set_viewport(390, 844, mobile=True)
        shot(chrome, "board-phone")
        chrome.wait_for(fits)
        chrome.set_viewport(1360, 1000)

        chrome.set_value(".board-ask textarea", "What moved in energy today?")
        chrome.click(".board-ask button")
        chrome.wait_for("location.pathname.startsWith('/spaces/')")
        chrome.wait_for("document.querySelector('.feed')?.innerText.includes('What moved in energy today?')")
        deadline = time.monotonic() + 10
        while not any(r.get("prompt") == "What moved in energy today?" for r in data["agents_seen"]["runs"]):
            assert time.monotonic() < deadline, data["agents_seen"]["runs"][-2:]
            time.sleep(0.1)
        chrome.click('.whisper-btn[title="Home"]')
        chrome.wait_for("location.pathname === '/board'")

        ok(client.patch("/api/preferences", json={"extras": {"start_page": "chat"}}, headers=as_("chloe")))
        chrome.goto(f"{srv.url}/")
        chrome.wait_for("location.pathname.startsWith('/spaces/')")


def test_figures_from_an_answer_go_on_home(client, data):
    """From an answer and from its source, for whoever may open it, and an agent's widget opens from its link."""
    require_chrome()
    from edge_api.app import app

    core, sess = data["core"], data["session"]
    space = ok(
        client.post(
            "/api/spaces",
            json={"kind": "private", "name": "Limits review", "members": ["ben"]},
            headers=as_("ana"),
        ),
        201,
    )["space_id"]
    task = core.post(
        f"{sess}/v1/tasks", json={"space_id": space, "requested_by": "ana", "agent_role": "lead"}
    ).json()["task_id"]
    label = core.post(f"{data['policy']}/v1/labels:intern", json={"all_of": [], "any_of": []}).json()[
        "label_id"
    ]
    query = {
        "kind": "exposure",
        "group_by": ["sector"],
        "limit": 50,
        "compare_to": "2026-01-31",
        "as_of": "2026-03-31",
        "measures": [{"name": "total", "op": "sum", "field": "exposure"}],
    }
    plain = {k: v for k, v in query.items() if k not in ("compare_to", "as_of")}
    reads = [
        {
            "label_id": label,
            "object_ref": f"query:exposure:{i}",
            "evidence": {
                "kind": "sql_aggregate",
                "title": "Exposures by sector",
                "plain_query": f"Exposures, question {i}.",
                "query": q,
                "columns": [{"key": "sector", "label": "Sector"}, {"key": "total", "label": "Total"}],
                "rows": [{"sector": "Energy", "total": 82.5}],
            },
        }
        for i, q in enumerate((plain, query))
    ]
    core.post(f"{sess}/v1/tasks/{task}/reads", json={"server": "store1", "items": reads}).raise_for_status()
    text = "Energy is our largest sector at $82.5 million `query:exposure:0`."
    message = core.post(f"{sess}/v1/tasks/{task}/deliver", json={"body": {"text": text}}).json()["message_id"]

    offered = ok(client.post("/api/widget-drafts", json={"message_id": message}, headers=as_("ben")))[
        "drafts"
    ]
    assert [d["spec"]["block"] for d in offered] == ["bar", "table"] and offered[1]["spec"]["query"][
        "compare_days"
    ] == 59
    assert ok(client.post("/api/widget-drafts", json={"message_id": message}, headers=as_("chloe"))) == {
        "drafts": []
    }

    with Served(app, "edge") as srv, ChromeSession(f"{srv.url}/healthz", width=1360, height=900) as chrome:
        chrome.wait_for("location.pathname === '/healthz'")
        chrome.eval("localStorage.setItem('conclave.user', 'ben')")
        chrome.goto(f"{srv.url}/spaces/{space}")
        chrome.wait_for("Boolean(document.querySelector('.ai-actions'))")
        shot(chrome, "answer")
        chrome.click_text(".ai-actions button", "Add to Home")
        chrome.wait_for("document.querySelectorAll('.widget-gallery button').length === 2")
        shot(chrome, "answer-choose")
        chrome.click(".widget-gallery button")
        chrome.wait_for("document.querySelectorAll('.widget-preview .recharts-bar-rectangle').length > 0")
        assert chrome.eval("Boolean(document.querySelector('.widget-editor [aria-label=\"Show as\"]'))"), (
            "the whole form can edit it"
        )
        shot(chrome, "answer-editor")
        chrome.click_text("button[type=submit]", "Add to Home")
        chrome.wait_for(
            "document.querySelector('[data-sonner-toast]')?.innerText.includes('Added to your Home page')"
        )

        chrome.click(".md-ref")
        chrome.wait_for("Boolean(document.querySelector('[data-testid=conclave-citation-drawer] table'))")
        shot(chrome, "source")
        chrome.click_text("[data-testid=conclave-citation-drawer] button", "Add to Home")
        chrome.wait_for("document.querySelectorAll('.widget-preview .recharts-bar-rectangle').length > 0")
        shot(chrome, "source-editor")
        chrome.click_text("button[type=submit]", "Add to Home")
        chrome.wait_for("!document.querySelector('.widget-editor')")

        new = core.post(
            f"{sess}/v1/tasks", json={"space_id": space, "requested_by": "ana", "agent_role": "lead"}
        ).json()["task_id"]
        made = ok(
            core.post(
                f"{sess}/v1/tasks/{new}/widgets",
                json={
                    "title": "Energy only",
                    "block": "number",
                    "size": "s",
                    "query": {
                        "kind": "exposure",
                        "measures": [{"name": "total", "op": "sum", "field": "exposure"}],
                    },
                },
            ),
            201,
        )
        chrome.eval("localStorage.setItem('conclave.user', 'ana')")
        chrome.goto(f"{srv.url}{made['url']}")
        chrome.wait_for("document.querySelector('.widget.is-linked')?.innerText.includes('Energy only')")
        assert chrome.eval("location.hash") == f"#{made['widget_id']}"
        shot(chrome, "linked")


def test_a_widget_is_shared_checked_and_added(client, data):
    """Its look goes out at once. The whole widget waits for a second person, and then reads with its new owner's access."""
    require_chrome()
    from edge_api.app import app

    energy = {
        **SPEC,
        "query": {
            **SPEC["query"],
            "filters": [{"field": "sector", "op": "in", "value": ["Energy", "Retail"]}],
        },
    }
    mine = ok(
        client.post("/api/widgets", json={"title": "Energy and retail", "spec": energy}, headers=as_("ben")),
        201,
    )["widget_id"]
    shares = f"/api/widgets/{mine}/shares"
    assert client.get(shares, headers=as_("chloe")).status_code == 404
    assert (
        client.post(shares, json={"kind": "all", "targets": ["firm"]}, headers=as_("ben")).status_code == 422
    )
    assert client.post("/api/widget-shares/wg_1234/add", headers=as_("chloe")).status_code == 404

    with Served(app, "edge") as srv, ChromeSession(f"{srv.url}/healthz", width=1360, height=950) as chrome:

        def open_as(who: str, path: str) -> None:
            chrome.goto(f"{srv.url}/healthz")
            chrome.wait_for("location.pathname === '/healthz'")
            chrome.eval(f"localStorage.setItem('conclave.user', '{who}')")
            chrome.goto(f"{srv.url}{path}")

        def pick_chloe() -> None:
            chrome.set_value("[aria-label='Find people or teams']", "chloe")
            chrome.wait_for(
                "document.querySelector('[aria-label=\"People and teams\"]')?.innerText.includes('Chloe')"
            )
            chrome.click("[aria-label='People and teams'] button")

        open_as("ben", "/board")
        card = '[aria-label="Energy and retail"]'
        chrome.wait_for(f"Boolean(document.querySelector('{card} .recharts-bar-rectangle'))")
        chrome.click(f"{card} [aria-label^=Options]")
        chrome.click_text(f"{card} button", "Share", exact=True)
        chrome.wait_for("Boolean(document.querySelector('[role=radiogroup]'))")
        pick_chloe()
        shot(chrome, "share-look")
        chrome.click_text("button", "Share the look")
        chrome.wait_for("document.querySelectorAll('[data-testid=share-row]').length === 1")
        chrome.click_text("[role=radio]", "The whole widget")
        pick_chloe()
        chrome.set_value("[aria-label='Why they need it']", "For the Monday call")
        shot(chrome, "share-whole")
        chrome.click_text("button", "Ask for approval")
        chrome.wait_for("document.querySelectorAll('[data-testid=share-row]').length === 2")
        shot(chrome, "share-waiting")

        look = ok(client.get("/api/widget-shares", headers=as_("chloe")))
        assert [s["kind"] for s in look] == ["layout"]
        assert not any(word in str(look[0]) for word in ("sector", "Energy", "exposure")), (
            "a look says nothing of the data"
        )
        asked = next(s for s in ok(client.get(shares, headers=as_("ben"))) if s["kind"] == "connected")
        assert asked["share_id"] in [
            s["share_id"] for s in ok(client.get("/api/widget-shares/to-check", headers=as_("frank")))
        ]

        open_as("frank", "/inbox")
        waiting = f"[data-testid=widget-share-card-{asked['share_id']}]"
        chrome.wait_for(f"Boolean(document.querySelector('{waiting}'))")
        shot(chrome, "share-inbox")
        chrome.click(f"{waiting} button")
        chrome.wait_for(
            "document.querySelector('.widget-facts')?.innerText.includes('Sector is one of Energy, Retail')"
        )
        chrome.wait_for("document.querySelectorAll('.widget-preview .recharts-bar-rectangle').length > 0")
        shot(chrome, "share-check")
        chrome.click_text("[role=dialog] button", "Approve", exact=True)
        chrome.wait_for(f"!document.querySelector('{waiting}')")

        open_as("chloe", "/board")
        chrome.wait_for("document.querySelectorAll('[data-testid=widget]').length > 0")
        chrome.click_text("button", "Add widget")
        chrome.wait_for("document.querySelectorAll('[data-testid=shared-widgets] button').length === 2")
        shot(chrome, "shared-with-me")
        chrome.click_text("[data-testid=shared-widgets] button", "Bar chart")
        chrome.wait_for(
            "document.querySelector('[role=dialog]').innerText.includes('Choose what yours shows')"
        )
        shot(chrome, "shared-look")
        chrome.goto(f"{srv.url}/board#{asked['share_id']}")
        chrome.wait_for("document.querySelector('[role=dialog]')?.innerText.includes('Shared by Ben')")
        chrome.wait_for("document.querySelectorAll('.widget-preview .recharts-bar-rectangle').length > 0")
        shot(chrome, "shared-whole")
        chrome.click_text("button[type=submit]", "Add to Home")
        chrome.wait_for(f"Boolean(document.querySelector('{card} .recharts-bar-rectangle'))")
        assert chrome.eval("location.hash") == ""

        chrome.set_viewport(390, 844, mobile=True)
        chrome.goto(f"{srv.url}/board#{look[0]['share_id']}")
        chrome.wait_for(
            "document.querySelector('[role=dialog]')?.innerText.includes('Choose what yours shows')"
        )
        shot(chrome, "shared-phone")

    ok(client.post(f"/api/widget-shares/{asked['share_id']}/end", headers=as_("ben")))
    assert client.post(f"/api/widget-shares/{asked['share_id']}/add", headers=as_("chloe")).status_code == 404
    assert "Energy and retail" in [
        w["title"] for w in ok(client.get("/api/board", headers=as_("chloe")))["widgets"]
    ], "a copy stays"


def test_a_team_board_is_asked_for_checked_and_opened(client, data):
    """Made on Home, checked in the inbox, and read by its people with their own access."""
    require_chrome()
    from edge_api.app import app

    ok(
        client.post("/api/widgets", json={"title": "Sectors for the desk", "spec": SPEC}, headers=as_("ben")),
        201,
    )
    assert client.get("/api/boards/tb_none1", headers=as_("ben")).status_code == 404
    assert (
        client.post(
            "/api/boards/not-one/refresh", json={"widget_ids": ["wg_1234"]}, headers=as_("ben")
        ).status_code
        == 404
    )

    with Served(app, "edge") as srv, ChromeSession(f"{srv.url}/healthz", width=1360, height=950) as chrome:

        def open_as(who: str, path: str) -> None:
            chrome.goto(f"{srv.url}/healthz")
            chrome.wait_for("location.pathname === '/healthz'")
            chrome.eval(f"localStorage.setItem('conclave.user', '{who}')")
            chrome.goto(f"{srv.url}{path}")

        open_as("ben", "/board")
        chrome.wait_for("document.querySelectorAll('[data-testid=widget]').length > 6")
        chrome.click_text("button", "Share as a board")
        chrome.wait_for("document.querySelectorAll('.board-choices input:checked').length > 4")
        chrome.set_value('input[placeholder^="Such as"]', "Credit desk")
        chrome.set_value("[aria-label='Find people or teams']", "chloe")
        chrome.wait_for(
            "document.querySelector('[aria-label=\"People and teams\"]')?.innerText.includes('Chloe')"
        )
        chrome.click("[aria-label='People and teams'] button")
        shot(chrome, "team-ask")
        chrome.click_text("button[type=submit]", "Ask for approval")
        chrome.wait_for("location.pathname.startsWith('/board/tb_')")
        chrome.wait_for("Boolean(document.querySelector('[data-testid=board-waiting]'))")
        shot(chrome, "team-waiting")
        board = chrome.eval("location.pathname.split('/').pop()")
        assert client.get(f"/api/boards/{board}", headers=as_("chloe")).status_code == 404

        open_as("frank", "/inbox")
        chrome.wait_for(
            "Boolean([...document.querySelectorAll('[data-testid^=widget-share-card]')].find(c => c.innerText.includes('Credit desk')))"
        )
        chrome.click_text("[data-testid^=widget-share-card] button", "Check board")
        chrome.wait_for("document.querySelectorAll('.board-check').length > 4")
        chrome.click(".board-check button")
        chrome.wait_for("Boolean(document.querySelector('.board-check .widget-preview .widget-number'))")
        shot(chrome, "team-check")
        chrome.click_text("[role=dialog] button", "Approve", exact=True)
        chrome.wait_for("!document.querySelector('[role=dialog]')")

        open_as("chloe", "/board")
        chrome.wait_for("document.querySelector('.page-tabs')?.innerText.includes('Credit desk')")
        chrome.click_text(".page-tab", "Credit desk")
        card = '[data-testid=team-board] [aria-label="Sectors for the desk"]'
        chrome.wait_for(f"Boolean(document.querySelector('{card} .recharts-bar-rectangle'))")
        shot(chrome, "team-open")
        chrome.click(f"{card} [aria-label^=Options]")
        chrome.click_text(f"{card} button", "Add to my Home")
        chrome.wait_for(
            "document.querySelector('[data-sonner-toast]')?.innerText.includes('Added to your Home')"
        )
        chrome.set_viewport(390, 844, mobile=True)
        shot(chrome, "team-phone")
        chrome.wait_for(
            "[...document.querySelectorAll('.page-view, main')].filter(e => e.scrollWidth > e.clientWidth + 1).length === 0"
        )
        chrome.set_viewport(1360, 950)

        open_as("ben", f"/board/{board}")
        chrome.wait_for(
            "[...document.querySelectorAll('.page-actions button')].some(b => b.innerText.includes('Change'))"
        )
        shot(chrome, "team-owner")

    assert "Sectors for the desk" in [
        w["title"] for w in ok(client.get("/api/board", headers=as_("chloe")))["widgets"]
    ]
    live = ok(client.get(f"/api/boards/{board}", headers=as_("ben")))["share_id"]
    ok(client.post(f"/api/widget-shares/{live}/end", headers=as_("ben")))
    assert client.get(f"/api/boards/{board}", headers=as_("chloe")).status_code == 404
