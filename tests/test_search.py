"""Edge API and headless Chrome tests for search everything (⌘K), /search, jump-to-place, and conversation paging."""

from __future__ import annotations

import base64
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import psycopg
import pytest

from .conftest import BASE, DB, Served


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _db_url() -> str:
    return f"{BASE}/{DB}"


def _insert_message(
    space_id: str,
    author: str,
    text: str,
    *,
    kind: str = "chat",
    labels: list[int] | None = None,
    thread_root_id: str | None = None,
    created_at: datetime | None = None,
) -> str:
    mid = f"msg_{uuid.uuid4().hex[:14]}"
    body = {"prompt": text} if kind == "task" else {"text": text}
    with psycopg.connect(_db_url(), autocommit=True) as conn:
        conn.execute(
            """
            insert into message (message_id, space_id, epoch, author, kind, body, label_ids, thread_root_id, created_at)
            select %s, space_id, current_epoch, %s, %s, %s, %s, %s, coalesce(%s, now())
            from space where space_id = %s
            """,
            (mid, author, kind, json.dumps(body), labels or [], thread_root_id, created_at, space_id),
        )
    return mid


def _upload_chunks(stack: dict, space_id: str, name: str, pages: list[str], who: str = "ana") -> str:
    base = os.environ.get("CONCLAVE_ARTIFACT_BASE", "file:///tmp")
    uri = f"s3://edge-test/{name}"
    if base.startswith("file://"):
        local_dir = Path(base.removeprefix("file://"))
        local_dir.mkdir(parents=True, exist_ok=True)
        fp = local_dir / f"{uuid.uuid4().hex[:8]}_{name}"
        fp.write_bytes(b"%PDF-1.4\n%%EOF\n")
        uri = f"file://{fp}"
    r = stack["core"].post(
        f"{stack['session']}/v1/spaces/{space_id}/uploads",
        json={
            "uploaded_by": who,
            "uri": uri,
            "name": name,
            "kind": "pdf",
            "size_bytes": 1024,
            "page_count": len(pages),
            "chunks": [{"page": i + 1, "ord": i, "heading": f"Section {i + 1}", "text": t} for i, t in enumerate(pages)],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["artifact_id"]


def _intern_label(stack: dict, groups: list[str]) -> int:
    r = stack["core"].post(f"{stack['policy']}/v1/labels:intern", json={"all_of": groups})
    assert r.status_code == 200, r.text
    return int(r.json()["label_id"])


def test_edge_search_permissions_kinds_and_people(client, stack):
    tag = uuid.uuid4().hex[:6]
    # Unauthenticated access is refused.
    assert client.post("/api/search", json={"q": "test"}).status_code == 401
    assert client.post("/api/search/people", json={"q": ""}).status_code == 401

    # Ana creates a shared private room with Ben (Chloe is NOT a member).
    room = client.post(
        "/api/spaces",
        json={"name": f"Beryllium Credit {tag}", "members": ["ben"]},
        headers=as_("ana"),
    ).json()["space_id"]

    msg_id = _insert_message(room, "ana", f"Beryllium_{tag} senior facility covenant is 4.5x.")
    ans_id = _insert_message(room, "agent:lead", f"Beryllium_{tag} EBITDA headroom stands at 0.8x.", kind="agent")
    file_id = _upload_chunks(
        stack,
        room,
        f"Beryllium_{tag}_Memo.pdf",
        ["Executive cover page", f"Section 2: Beryllium_{tag} leverage covenant triggers at 5.0x."],
    )
    note_id = client.post(
        f"/api/spaces/{room}/memories",
        json={"title": f"Beryllium_{tag} thesis", "body": f"Watch Beryllium_{tag} coverage ratio."},
        headers=as_("ana"),
    ).json()["memory_id"]
    skill_id = client.post(
        "/api/skills",
        json={
            "slug": f"beryllium-{tag}",
            "name": f"Beryllium_{tag} screen",
            "scope": "personal",
            "instructions": "Check leverage.",
        },
        headers=as_("ana"),
    ).json()["skill_id"]

    # Labeled agent answer requiring deal-falcon (Ana holds it; Ben does not).
    falcon_label = _intern_label(stack, ["deal-falcon"])
    secret_ans = _insert_message(
        room,
        "agent:lead",
        f"Beryllium_{tag} falcon-only side letter",
        kind="agent",
        labels=[falcon_label],
    )

    # Ana finds every kind including the labeled answer and personal skill.
    ana_res = client.post("/api/search", json={"q": f"Beryllium_{tag}"}, headers=as_("ana"))
    assert ana_res.status_code == 200, ana_res.text
    by_kind = {g["kind"]: g["items"] for g in ana_res.json()["groups"]}
    assert msg_id in [i["id"] for i in by_kind["message"]]
    assert {ans_id, secret_ans} <= {i["id"] for i in by_kind["answer"]}
    [file_hit] = by_kind["file"]
    assert file_hit["id"] == file_id and file_hit["page"] == 2 and file_hit["mark"]
    assert note_id in [i["id"] for i in by_kind["note"]]
    assert skill_id in [i["id"] for i in by_kind["skill"]]

    # Ben sees the room items he is entitled to, NEVER the deal-falcon answer or Ana's personal skill.
    ben_res = client.post("/api/search", json={"q": f"Beryllium_{tag}"}, headers=as_("ben")).json()
    ben_ids = {i["id"] for g in ben_res["groups"] for i in g["items"]}
    assert {msg_id, ans_id, file_id, note_id} <= ben_ids
    assert secret_ans not in ben_ids
    assert skill_id not in ben_ids

    # Chloe (outside the room) finds nothing and gets 404 when filtering to that room.
    chloe_res = client.post("/api/search", json={"q": f"Beryllium_{tag}"}, headers=as_("chloe")).json()
    assert chloe_res == {"groups": [], "filters": [], "problems": [], "incomplete": False}
    assert client.post("/api/search", json={"q": f"Beryllium_{tag}", "space_id": room}, headers=as_("chloe")).status_code == 404

    # People suggestions only return teammates who share a room (create an isolated outsider so session state can't interfere).
    outsider = f"outsider_{tag}"
    stack["core"].post(
        f"{stack['session']}/v1/principals",
        json={"principal_id": outsider, "display_name": f"Oscar Isolated {tag}", "barrier": "public", "groups": ["research"]},
    ).raise_for_status()
    people_ana = client.post("/api/search/people", json={"q": "ben"}, headers=as_("ana")).json()
    assert any(p["principal_id"] == "ben" for p in people_ana)
    people_ana_out = client.post("/api/search/people", json={"q": f"oscar isolated {tag}"}, headers=as_("ana")).json()
    assert not any(p["principal_id"] == outsider for p in people_ana_out)
    people_out = client.post("/api/search/people", json={"q": "ben"}, headers=as_(outsider)).json()
    assert not any(p["principal_id"] == "ben" for p in people_out)

    # NUL byte rejected (400), oversized query rejected (422).
    assert client.post("/api/search", json={"q": "bad\x00term"}, headers=as_("ana")).status_code == 400
    assert client.post("/api/search", json={"q": "x" * 301}, headers=as_("ana")).status_code == 422


def test_edge_paging_epoch_and_thread_jumps(client, stack):
    tag = uuid.uuid4().hex[:6]
    # Private room starts with Ana only -> pre-join message -> invite Ben -> post-join messages.
    room = client.post("/api/spaces", json={"name": f"Paging {tag}", "members": []}, headers=as_("ana")).json()["space_id"]
    base_ts = datetime(2026, 2, 1, 10, 0, tzinfo=UTC)
    pre_join = _insert_message(room, "ana", f"Prejoin secret {tag}", created_at=base_ts)

    client.post(f"/api/spaces/{room}/members", json={"principal_id": "ben"}, headers=as_("ana")).raise_for_status()

    # Create 75 post-join messages with groups of 3 sharing identical timestamps.
    falcon_label = _intern_label(stack, ["deal-falcon"])
    hidden_mid = _insert_message(
        room,
        "agent:lead",
        f"Hidden falcon item {tag}",
        kind="agent",
        labels=[falcon_label],
        created_at=base_ts + timedelta(minutes=20),
    )
    post_ids = [
        _insert_message(room, "ana", f"Postjoin line {i} {tag}", created_at=base_ts + timedelta(minutes=10 + i // 3))
        for i in range(75)
    ]
    reply_id = _insert_message(
        room,
        "ben",
        f"Thread reply {tag}",
        thread_root_id=post_ids[12],
        created_at=base_ts + timedelta(minutes=99),
    )

    # Outsider gets 404.
    assert client.get(f"/api/spaces/{room}/messages/page", headers=as_("chloe")).status_code == 404

    # Ben pages all the way backward in chunks of 20: zero duplicates, hidden & pre-join absent, reaches older=None.
    collected: list[str] = []
    cursor = None
    for _ in range(10):
        params = {"limit": 20, **({"before": cursor} if cursor else {})}
        r = client.get(f"/api/spaces/{room}/messages/page", params=params, headers=as_("ben"))
        assert r.status_code == 200, r.text
        body = r.json()
        page_ids = [m["message_id"] for m in body["messages"]]
        collected = page_ids + collected
        cursor = body["older"]
        if cursor is None:
            break
    assert cursor is None
    assert len(collected) == len(set(collected))
    assert set(post_ids) <= set(collected)
    assert pre_join not in collected
    assert hidden_mid not in collected

    # Jumping around pre-join or unlabeled-for-Ben messages returns 404.
    assert client.get(f"/api/spaces/{room}/messages/page", params={"around": pre_join}, headers=as_("ben")).status_code == 404
    assert client.get(f"/api/spaces/{room}/messages/page", params={"around": hidden_mid}, headers=as_("ben")).status_code == 404

    # Jumping around a mid-history message returns both cursors and pages forward cleanly to the tail.
    around = client.get(
        f"/api/spaces/{room}/messages/page",
        params={"around": post_ids[30], "limit": 20},
        headers=as_("ben"),
    ).json()
    assert around["focus_id"] == post_ids[30]
    assert around["older"] and around["newer"]
    forward = client.get(
        f"/api/spaces/{room}/messages/page",
        params={"after": around["newer"], "limit": 100},
        headers=as_("ben"),
    ).json()
    assert forward["newer"] is None
    assert post_ids[-1] in [m["message_id"] for m in forward["messages"]]

    # Jumping around a thread reply returns its thread_root_id and includes root in the main page.
    tr = client.get(
        f"/api/spaces/{room}/messages/page",
        params={"around": reply_id, "limit": 20},
        headers=as_("ben"),
    ).json()
    assert tr["focus_id"] == reply_id and tr["thread_root_id"] == post_ids[12]
    assert post_ids[12] in [m["message_id"] for m in tr["messages"]]


def _find_chrome_bin() -> str | None:
    for cand in (
        os.environ.get("CHROME_BIN"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
    ):
        if cand and Path(cand).exists():
            return cand
    return None


class _CDP:
    """Minimal synchronous Chrome DevTools Protocol client for browser verification."""

    def __init__(self, ws_url: str) -> None:
        import websockets.sync.client as ws_sync

        self._ws = ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=20 * 1024 * 1024)
        self._id = 0

    def close(self) -> None:
        self._ws.close()

    def call(self, method: str, params: dict | None = None) -> dict:
        self._id += 1
        req_id = self._id
        self._ws.send(json.dumps({"id": req_id, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self._ws.recv(timeout=15))
            if msg.get("id") == req_id:
                return msg.get("result", {})

    def eval(self, expr: str):
        res = self.call(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": True},
        )
        return res.get("result", {}).get("value")

    def set_input(self, selector: str, value: str) -> bool:
        return bool(
            self.eval(
                f"""(() => {{
                  const el = document.querySelector({json.dumps(selector)});
                  if (!el) return false;
                  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
                    : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
                    : HTMLInputElement.prototype;
                  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                  if (setter) setter.call(el, {json.dumps(value)});
                  else el.value = {json.dumps(value)};
                  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                  return true;
                }})()"""
            )
        )

    def wait_for(self, expr: str, timeout: float = 8.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            val = self.eval(expr)
            if val:
                return val
            time.sleep(0.1)
        return None

    def screenshot(self, path: Path) -> None:
        res = self.call("Page.captureScreenshot", {"format": "png"})
        data = res.get("data")
        if data:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(base64.b64decode(data))


def test_chrome_search_palette_jumps_paging_and_5000_room(client, stack):
    """End-to-end headless Chrome verification:
    - Command-K palette: open via button & shortcut, debounced grouped results, highlights, Tab room scope, Ask agent
    - Jump to file page with highlight, jump to old message, jump to thread reply, jump to missing message
    - Scroll anchoring on prepend & async height resize above anchor
    - Full /search page filters, light/dark, and 390px phone width without overflow
    - 5,000-message room smoothness & DOM windowing check
    """
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    tag = uuid.uuid4().hex[:6]
    # 1. Seed a rich workspace for Ana with messages, an answer, a multi-page file, a pinned note, a thread reply,
    #    and a 160-message history room, PLUS a 5,000-message room for smoothness measurement.
    room = client.post(
        "/api/spaces",
        json={"name": f"Aurora Deal {tag}", "members": ["ben"]},
        headers=as_("ana"),
    ).json()["space_id"]

    start = datetime(2026, 1, 10, 9, 0, tzinfo=UTC)
    history_ids = [
        _insert_message(
            room,
            "ana" if i % 2 == 0 else "ben",
            f"Aurora_{tag} history turn {i:03d}: reviewing debt schedule line {i}.",
            created_at=start + timedelta(minutes=i),
        )
        for i in range(150)
    ]
    old_target = history_ids[15]
    reply_root = history_ids[22]
    reply_mid = _insert_message(
        room,
        "ben",
        f"Aurora_{tag} nested reply confirming waiver extension.",
        thread_root_id=reply_root,
        created_at=start + timedelta(minutes=200),
    )
    _insert_message(
        room,
        "agent:lead",
        f"Aurora_{tag} covenant summary: net leverage 3.8x vs 4.5x cap.",
        kind="agent",
        created_at=start + timedelta(minutes=210),
    )
    pdf_id = _upload_chunks(
        stack,
        room,
        f"Aurora_{tag}_Credit_Agreement.pdf",
        [
            "Table of contents and definitions.",
            f"Section 7.11: Aurora_{tag} maximum leverage covenant shall not exceed 4.50 to 1.00.",
            "Schedules and exhibits.",
        ],
    )
    client.post(
        f"/api/spaces/{room}/memories",
        json={"title": f"Aurora_{tag} key note", "body": f"Aurora_{tag} amendment signed."},
        headers=as_("ana"),
    ).raise_for_status()

    # 5,000-message room seeded directly via Postgres COPY (takes <0.5s)
    big_room = client.post(
        "/api/spaces",
        json={"name": f"Mega Room {tag}", "members": ["ben"]},
        headers=as_("ana"),
    ).json()["space_id"]
    with (
        psycopg.connect(_db_url(), autocommit=True) as conn,
        conn.cursor().copy(
            "copy message (message_id, space_id, epoch, author, kind, body, label_ids, thread_root_id, created_at) from stdin"
        ) as cp,
    ):
            for i in range(5000):
                cp.write_row((
                    f"m5k_{tag}_{i:05d}",
                    big_room,
                    1,
                    "ana" if i % 2 == 0 else "ben",
                    "chat",
                    psycopg.types.json.Jsonb({"text": f"Long room turn {i:04d} for windowing check."}),
                    [],
                    None,
                    start + timedelta(seconds=i * 15),
                ))

    shot_dir = Path(os.environ["CONCLAVE_SEARCH_SCREENSHOT_DIR"]) if os.environ.get("CONCLAVE_SEARCH_SCREENSHOT_DIR") else None
    edge_srv = Served(edge_app, "edge-search-chrome")
    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-search-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--window-size=1280,820",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            f"{edge_srv.url}/spaces/{room}",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    cdp: _CDP | None = None
    try:
        ws_url = None
        for _ in range(50):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                tab = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if tab:
                    ws_url = tab["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.1)
                continue
            time.sleep(0.1)
        assert ws_url, "Chrome CDP did not become ready"
        cdp = _CDP(ws_url)
        cdp.call("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 820, "deviceScaleFactor": 2, "mobile": False})

        # Sign in as Ana in dev mode via localStorage once the SPA boots on the origin
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-sign-in\"]'))", timeout=10.0), "Sign-in screen did not boot"
        cdp.eval(f"localStorage.setItem('conclave.user', 'ana'); location.href = {json.dumps(f'{edge_srv.url}/spaces/{room}')}; true")
        assert cdp.wait_for("document.querySelectorAll('[data-message-id]').length >= 50", timeout=10.0), "Room did not load latest page"

        # 2. Scroll anchoring test on prepend AND async height change above anchor!
        cdp.eval("""(() => {
          const feed = document.querySelector('.feed');
          feed.scrollTop = 320;
          feed.dispatchEvent(new Event('scroll'));
        })()""")
        time.sleep(0.15)
        anchor_before = cdp.eval("""(() => {
          const feed = document.querySelector('.feed');
          const fTop = feed.getBoundingClientRect().top;
          for (const el of document.querySelectorAll('[data-message-id]')) {
            const r = el.getBoundingClientRect();
            if (r.bottom > fTop + 4) return { id: el.dataset.messageId, top: r.top - fTop, count: document.querySelectorAll('[data-message-id]').length };
          }
          return null;
        })()""")
        assert anchor_before and anchor_before["id"]
        # Trigger Load older button directly and verify anchor stays steady
        cdp.eval("document.querySelector('[data-testid=\"conclave-load-older\"] button')?.click(); true")
        assert cdp.wait_for(f"document.querySelectorAll('[data-message-id]').length > {anchor_before['count']}", timeout=6.0)
        time.sleep(0.25)
        anchor_after_prepend = cdp.eval(f"""(() => {{
          const feed = document.querySelector('.feed');
          const el = document.querySelector('[data-message-id="{anchor_before["id"]}"]');
          if (!feed || !el) return null;
          return el.getBoundingClientRect().top - feed.getBoundingClientRect().top;
        }})()""")
        assert anchor_after_prepend is not None and abs(anchor_after_prepend - anchor_before["top"]) < 4.0, (
            f"Scroll jumped on prepend: before={anchor_before['top']} after={anchor_after_prepend}"
        )

        # Simulate an image/chart loading ABOVE the anchor (+240px height growth) -> ResizeObserver holds anchor steady!
        cdp.eval(f"""(() => {{
          const all = [...document.querySelectorAll('[data-message-id]')];
          const idx = all.findIndex(e => e.dataset.messageId === {json.dumps(anchor_before["id"])});
          if (idx > 2) {{
            const above = all[idx - 3];
            const box = document.createElement('div');
            box.style.height = '240px';
            box.dataset.simImage = '1';
            above.appendChild(box);
          }}
        }})()""")
        time.sleep(0.25)
        anchor_after_resize = cdp.eval(f"""(() => {{
          const feed = document.querySelector('.feed');
          const el = document.querySelector('[data-message-id="{anchor_before["id"]}"]');
          if (!feed || !el) return null;
          return el.getBoundingClientRect().top - feed.getBoundingClientRect().top;
        }})()""")
        if anchor_after_resize is None or abs(anchor_after_resize - anchor_before["top"]) >= 4.0:
            diag = cdp.eval(f"""(() => {{
              const feed = document.querySelector('.feed');
              const div = document.querySelector('[data-testid="new-messages-divider"]');
              const stack = document.querySelector('.feed-list-stack');
              return {{
                scrollTop: feed?.scrollTop,
                scrollHeight: feed?.scrollHeight,
                total: stack?.dataset.totalMessages,
                hasDivider: Boolean(div),
                dividerH: div?.getBoundingClientRect().height,
                dividerParentId: div?.closest('[data-message-id]')?.dataset.messageId,
                anchorBefore: {json.dumps(anchor_before)},
                anchorAfterPrepend: {json.dumps(anchor_after_prepend)},
                anchorAfterResize: {json.dumps(anchor_after_resize)},
              }};
            }})()""")
            raise AssertionError(
                f"Scroll jumped after async height change above viewport: before={anchor_before['top']} after={anchor_after_resize} diag={diag}"
            )

        # 3. Open Command Palette from the visible sidebar search button
        assert cdp.eval("Boolean(document.querySelector('[data-testid=\"sidebar-search-btn\"]'))")
        cdp.eval("document.querySelector('[data-testid=\"sidebar-search-btn\"]').click(); true")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-command-palette\"]'))")
        if shot_dir:
            cdp.screenshot(shot_dir / "01-palette-empty-light.png")

        # Type query, wait for grouped server results with highlighted snippets
        cdp.set_input('[data-testid="conclave-command-palette"] input[role="combobox"]', f"Aurora_{tag} covenant")
        assert cdp.wait_for("document.querySelectorAll('[data-testid=\"conclave-command-palette\"] mark.search-hit').length >= 2", timeout=6.0)
        if shot_dir:
            cdp.screenshot(shot_dir / "02-palette-results-light.png")

        # Press Tab to narrow to the current room
        cdp.eval("""(() => {
          const inp = document.querySelector('[data-testid="conclave-command-palette"] input[role="combobox"]');
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        })()""")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"cmdk-room-scope\"]'))")

        # ArrowDown moves selection, and selection stays stable while another search resolves
        sel_before = cdp.eval("document.querySelector('[data-testid=\"conclave-command-palette\"] [aria-selected=\"true\"]')?.dataset.entryKey")
        cdp.eval("""(() => {
          const inp = document.querySelector('[data-testid="conclave-command-palette"] input[role="combobox"]');
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        })()""")
        sel_after = cdp.eval("document.querySelector('[data-testid=\"conclave-command-palette\"] [aria-selected=\"true\"]')?.dataset.entryKey")
        assert sel_before and sel_after and sel_before != sel_after

        # Click "Ask the agent about ..." -> prefills composer in the current room
        cdp.eval("document.querySelector('[data-entry-key=\"action:ask-agent\"]')?.click(); true")
        prefilled = cdp.wait_for("document.querySelector('.composer textarea')?.value", timeout=4.0)
        assert prefilled and f"Aurora_{tag} covenant" in prefilled

        # Re-open palette via Ctrl+K shortcut, search, and click the file hit -> ArtifactDrawer page 2 + highlight
        cdp.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })); true")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-command-palette\"]'))")
        cdp.set_input('[data-testid="conclave-command-palette"] input[role="combobox"]', f"Aurora_{tag} covenant")
        assert cdp.wait_for(
            f"[...document.querySelectorAll('[data-testid=\"conclave-command-palette\"] a.cmdk-row')].some(a => a.getAttribute('href')?.includes({json.dumps(pdf_id)}))",
            timeout=6.0,
        )
        clicked = cdp.eval(f"""(() => {{
          const links = [...document.querySelectorAll('[data-testid="conclave-command-palette"] a.cmdk-row')];
          const hit = links.find(a => a.getAttribute('href')?.includes({json.dumps(pdf_id)}));
          if (!hit) return false;
          hit.click();
          return true;
        }})()""")
        assert clicked
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-artifact-drawer\"] mark.quote-hit'))", timeout=8.0)
        assert "page=2" in str(cdp.eval("location.search"))

        # 4. Jump straight to an old message (/spaces/:id/messages/:old_target)
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/spaces/{room}/messages/{old_target}')}; true")
        assert cdp.wait_for(f"Boolean(document.querySelector('[data-message-id=\"{old_target}\"][data-highlighted=\"true\"]'))", timeout=8.0)
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-jump-latest\"]'))")
        # Reaching beginning of conversation via older load (old_target is #15 so already at beginning!)
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-feed-beginning\"]'))")
        # Return to latest
        cdp.eval("document.querySelector('[data-testid=\"conclave-jump-latest\"]').click(); true")
        assert cdp.wait_for("!document.querySelector('[data-testid=\"conclave-jump-latest\"]')", timeout=6.0)

        # 5. Jump to a thread reply -> opens SpaceThreadDrawer and highlights reply
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/spaces/{room}/messages/{reply_mid}')}; true")
        assert cdp.wait_for(
            f"Boolean(document.querySelector('[data-testid=\"conclave-thread-drawer\"] [data-message-id=\"{reply_mid}\"]'))",
            timeout=8.0,
        )

        # 6. Jump to a missing/inaccessible message -> shows calm unavailable notice
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/spaces/{room}/messages/msg_unavailable_999')}; true")
        notice_text = cdp.wait_for("document.querySelector('[data-testid=\"conclave-focus-notice\"]')?.textContent", timeout=8.0)
        assert notice_text and "not available" in notice_text.lower()

        # 7. Full /search page (light mode, dark mode, 390px mobile)
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/search')}; true")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-search-view\"]'))", timeout=8.0)
        cdp.set_input('[data-testid="conclave-search-view"] input[aria-label="Search query"]', f"Aurora_{tag}")
        assert cdp.wait_for("document.querySelectorAll('[data-testid^=\"search-hit-\"]').length >= 3", timeout=8.0)
        if shot_dir:
            cdp.screenshot(shot_dir / "03-search-page-light.png")

        # Dark mode screenshots & check
        cdp.eval("document.documentElement.classList.add('dark'); true")
        time.sleep(0.15)
        if shot_dir:
            cdp.screenshot(shot_dir / "04-search-page-dark.png")
        cdp.eval("document.querySelector('[data-testid=\"sidebar-search-btn\"]').click(); true")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-command-palette\"]'))")
        cdp.set_input('[data-testid="conclave-command-palette"] input[role="combobox"]', f"Aurora_{tag} covenant")
        assert cdp.wait_for("document.querySelectorAll('[data-testid=\"conclave-command-palette\"] mark.search-hit').length >= 1", timeout=6.0)
        if shot_dir:
            cdp.screenshot(shot_dir / "05-palette-dark.png")
        cdp.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true")

        # Mobile 390px viewport check (zero horizontal overflow on /search and CommandPalette!)
        cdp.eval("document.documentElement.classList.remove('dark'); true")
        cdp.call("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True})
        time.sleep(0.2)
        overflow_search = cdp.eval("document.documentElement.scrollWidth - window.innerWidth")
        assert overflow_search <= 1, f"/search overflows horizontally at 390px by {overflow_search}px"
        if shot_dir:
            cdp.screenshot(shot_dir / "06-search-mobile-390.png")
        cdp.eval("document.querySelector('.mobile-bar [aria-label=\"Open command palette\"]').click(); true")
        assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-command-palette\"]'))")
        cdp.set_input('[data-testid="conclave-command-palette"] input[role="combobox"]', f"Aurora_{tag}")
        assert cdp.wait_for("document.querySelectorAll('[data-testid=\"conclave-command-palette\"] mark.search-hit').length >= 1", timeout=6.0)
        overflow_palette = cdp.eval("document.documentElement.scrollWidth - window.innerWidth")
        assert overflow_palette <= 1, f"CommandPalette overflows horizontally at 390px by {overflow_palette}px"
        if shot_dir:
            cdp.screenshot(shot_dir / "07-palette-mobile-390.png")

        # 8. 5,000-message room smoothness & DOM windowing verification
        cdp.call("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 820, "deviceScaleFactor": 2, "mobile": False})
        t0 = time.perf_counter()
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/spaces/{big_room}')}; true")
        assert cdp.wait_for("Number(document.querySelector('.feed-list-stack')?.dataset.totalMessages || 0) >= 60", timeout=10.0)
        initial_load_ms = (time.perf_counter() - t0) * 1000
        # Page backward 4 times (240+ messages loaded) to activate windowing (threshold 140) and verify bounded DOM
        for expected in (120, 180, 240):
            if (cdp.eval("Number(document.querySelector('.feed-list-stack')?.dataset.totalMessages || 0)") or 0) < expected:
                assert cdp.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-load-older\"] button'))", timeout=8.0)
                cdp.eval("document.querySelector('[data-testid=\"conclave-load-older\"] button').click(); true")
            assert cdp.wait_for(f"Number(document.querySelector('.feed-list-stack')?.dataset.totalMessages || 0) >= {expected}", timeout=8.0)
        # Scroll across the windowed feed and measure frame latency
        scroll_ms = cdp.eval("""(async () => {
          const feed = document.querySelector('.feed');
          const t0 = performance.now();
          for (const frac of [0.1, 0.4, 0.7, 0.95, 0.25, 0.6]) {
            feed.scrollTop = Math.round(feed.scrollHeight * frac);
            feed.dispatchEvent(new Event('scroll'));
            await new Promise(r => requestAnimationFrame(r));
          }
          return Math.round((performance.now() - t0) / 6);
        })()""")
        stats = cdp.eval("""(() => {
          const stack = document.querySelector('.feed-list-stack');
          return {
            virtualized: stack?.dataset.virtualized,
            total: Number(stack?.dataset.totalMessages || 0),
            rendered: Number(stack?.dataset.renderedMessages || 0),
          };
        })()""")
        assert stats["virtualized"] == "true"
        assert stats["total"] >= 240
        assert stats["rendered"] < stats["total"], f"Expected windowed DOM, got {stats}"
        # Jump directly to message #2500 in the 5,000-message room
        t_jump = time.perf_counter()
        mid_5k = f"m5k_{tag}_02500"
        cdp.eval(f"location.href = {json.dumps(f'{edge_srv.url}/spaces/{big_room}/messages/{mid_5k}')}; true")
        assert cdp.wait_for(f"Boolean(document.querySelector('[data-message-id=\"{mid_5k}\"][data-highlighted=\"true\"]'))", timeout=8.0)
        jump_5k_ms = (time.perf_counter() - t_jump) * 1000
        assert initial_load_ms < 5000
        print(
            f"\n[5000-msg room] initial load {initial_load_ms:.0f}ms, jump #2500 {jump_5k_ms:.0f}ms, "
            f"loaded={stats['total']} msgs, rendered DOM rows={stats['rendered']}, avg scroll frame {scroll_ms}ms"
        )
    finally:
        if cdp is not None:
            cdp.close()
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)
        edge_srv.server.should_exit = True
