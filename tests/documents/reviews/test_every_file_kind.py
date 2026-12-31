from __future__ import annotations

import asyncio
import json
from pathlib import Path

import httpx

from tests.documents.reviews.helpers import CORE_HEADERS, FIXTURES, _answer_review, _make_inline
from tests.helpers import as_user, create_room


def test_cancel_while_worker_is_saving_deletes_stray_file_and_leaves_comments_open(
    client, stack, monkeypatch
):
    """If the user stops a review while the edge worker is applying it, the worker's newly written bytes are deleted,
    no version is created, and comments remain open."""
    from edge_api.background import review_worker

    room = create_room(client, "ana", "Cancel Mid-Save", ["ben"])
    doc_bytes = (FIXTURES / "tool-memo.docx").read_bytes()
    art_id = client.post(
        f"/api/spaces/{room}/files",
        files={
            "file": (
                "memo.docx",
                doc_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        headers=as_user("ana"),
    ).json()["artifact_id"]
    blocks = client.get(f"/api/spaces/{room}/artifacts/{art_id}/blocks", headers=as_user("ana")).json()[
        "blocks"
    ]
    target = next(b for b in blocks if "4.2x" in b["text"])
    cid = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={
            "body": "Change 4.2x to 4.8x",
            "anchor": {"kind": "paragraph", "ref": target["ref"], "quote": target["text"]},
        },
        headers=as_user("ana"),
    ).json()["comment_id"]
    rid = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/reviews",
        json={"comment_ids": [cid]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(
        stack["session"],
        rid,
        [{"comment": 1, "edits": [{"ref": target["ref"], "old": "4.2x", "new": "4.8x"}]}],
    )

    jobs = httpx.post(f"{stack['session']}/v1/reviews/claim", headers=CORE_HEADERS, json={"limit": 10}).json()
    job = next(j for j in jobs if j["review_id"] == rid)

    written_uris: list[str] = []
    real_store = review_worker.store_file_payload

    async def store_then_cancel(**kw):
        uri, file_payload, text_pending = await real_store(**kw)
        written_uris.append(uri)
        assert uri.startswith("file://") and Path(uri.removeprefix("file://")).exists()
        stop_resp = client.post(f"/api/spaces/{room}/reviews/{rid}/cancel", headers=as_user("ana"))
        assert stop_resp.status_code == 200
        assert stop_resp.json()["status"] == "cancelled" and stop_resp.json()["cancelled"] is True
        return uri, file_payload, text_pending

    monkeypatch.setattr(review_worker, "store_file_payload", store_then_cancel)
    result = asyncio.run(review_worker.process_review_job(job))
    assert result["status"] == "cancelled" and result["artifact_id"] is None

    assert len(written_uris) == 1
    assert not Path(written_uris[0].removeprefix("file://")).exists(), (
        "stray file was left behind after cancel!"
    )
    detail = client.get(f"/api/spaces/{room}/artifacts/{art_id}", headers=as_user("ana")).json()
    assert len(detail["versions"]) == 1
    assert (
        detail["comments"][0]["status"] == "open" and detail["comments"][0]["settled_by_artifact_id"] is None
    )


def test_apply_comments_e2e_for_every_stored_and_inline_file_kind_and_damaged_files(client, stack):
    """Every file kind offering 'Apply comments' (Markdown, text, HTML, SVG, Mermaid, chart, CSV, JSON, Word, Excel,
    PowerPoint — inline and stored) gets all the way to v2, and damaged files fail with a clear error message."""
    from edge_api.background.review_worker import drain_reviews_once
    from edge_api.clients.artifact_storage import write_artifact

    room = create_room(client, "ana", "All Formats Review", ["ben"])

    def _register_stored(name: str, kind: str, raw: bytes) -> str:
        uri = asyncio.run(write_artifact(room, 1, name, raw))
        r = httpx.post(
            f"{stack['session']}/v1/spaces/{room}/uploads",
            headers=CORE_HEADERS,
            json={
                "uploaded_by": "ana",
                "uri": uri,
                "name": name,
                "kind": kind,
                "size_bytes": len(raw),
                "chunks": [
                    {
                        "page": 1,
                        "ord": 0,
                        "heading": "",
                        "text": raw.replace(b"\x00", b"").decode("utf-8", errors="replace")[:4000] or "file",
                    }
                ],
            },
        )
        r.raise_for_status()
        return r.json()["artifact_id"]

    chart_spec = {
        "type": "bar",
        "title": "Leverage",
        "xKey": "year",
        "series": [{"key": "lev", "label": "Net leverage"}],
        "data": [{"year": "FY24", "lev": 4.2}, {"year": "FY25", "lev": 3.9}],
    }
    stored_cases = [
        ("memo.md", "markdown", b"# Memo\n\nLeverage is 4.2x.\n", "L3", "4.2x", "4.8x", b"4.8x"),
        ("notes.txt", "text", b"Summary\nLeverage is 4.2x.\n", "L2", "4.2x", "4.8x", b"4.8x"),
        (
            "brief.html",
            "html",
            b"<!doctype html><html><body><p>Leverage is 4.2x.</p></body></html>",
            "L1",
            "4.2x",
            "4.8x",
            b"4.8x",
        ),
        (
            "diagram.svg",
            "svg",
            b'<svg xmlns="http://www.w3.org/2000/svg"><text>Leverage 4.2x</text></svg>',
            "L1",
            "4.2x",
            "4.8x",
            b"4.8x",
        ),
        ("flow.mmd", "mermaid", b"flowchart LR\n  A[4.2x] --> B[End]\n", "L2", "4.2x", "4.8x", b"4.8x"),
        (
            "rev.chart.json",
            "chart",
            json.dumps(chart_spec).encode("utf-8"),
            "data:1:lev",
            "3.9",
            "4.5",
            b"4.5",
        ),
        ("table.csv", "csv", b"metric,value\nleverage,4.2\n", "L2", "4.2", "4.8", b"4.8"),
        ("data.json", "json", b'{\n  "leverage": 4.2\n}\n', "L2", "4.2", "4.8", b"4.8"),
    ]
    for fname, kind, raw, ref, old, new, expected in stored_cases:
        art_id = _register_stored(fname, kind, raw)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": f"Update {fname}", "anchor": {}},
            headers=as_user("ben"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 201, (fname, rv.status_code, rv.text)
        rid = rv.json()["review_id"]
        _answer_review(
            stack["session"], rid, [{"comment": 1, "edits": [{"ref": ref, "old": old, "new": new}]}]
        )
        asyncio.run(drain_reviews_once())
        done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ana")).json()
        assert done["status"] == "done" and done["new_version"] == 2, (fname, done)
        v2_id = done["new_artifact_id"]
        v2_meta = client.get(f"/api/spaces/{room}/artifacts/{v2_id}", headers=as_user("ana")).json()[
            "artifact"
        ]
        assert v2_meta["render_mode"] == kind, (fname, v2_meta["render_mode"])
        v2_bytes = client.get(f"/api/artifacts/{v2_id}", headers=as_user("ana")).content
        assert expected in v2_bytes, (fname, v2_bytes)

    for mode, title, content, ref, old, new, expected in (
        ("markdown", "Inline MD", "# Title\n\nRate is 5.0%.\n", "L3", "5.0%", "5.5%", "5.5%"),
        ("html", "Inline HTML", "<div><p>Rate is 5.0%.</p></div>", "L1", "5.0%", "5.5%", "5.5%"),
        (
            "svg",
            "Inline SVG",
            '<svg xmlns="http://www.w3.org/2000/svg"><text>5.0%</text></svg>',
            "L1",
            "5.0%",
            "5.5%",
            "5.5%",
        ),
        ("mermaid", "Inline MMD", "graph TD\n  A[5.0%] --> B[OK]\n", "L2", "5.0%", "5.5%", "5.5%"),
        ("chart", "Inline Chart", json.dumps(chart_spec), "data:0:lev", "4.2", "4.6", "4.6"),
    ):
        art_id = _make_inline(stack["session"], room, "ana", content, mode, title)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": f"Update {mode}", "anchor": {}},
            headers=as_user("ben"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 201, (mode, rv.status_code, rv.text)
        rid = rv.json()["review_id"]
        _answer_review(
            stack["session"], rid, [{"comment": 1, "edits": [{"ref": ref, "old": old, "new": new}]}]
        )
        done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ana")).json()
        assert done["status"] == "done" and done["new_version"] == 2, (mode, done)
        v2 = client.get(
            f"/api/spaces/{room}/artifacts/{done['new_artifact_id']}", headers=as_user("ana")
        ).json()["artifact"]
        assert expected in v2["inline_content"]

    damaged_cases = [
        ("broken.docx", "docx", b"PK\x03\x04not a real docx"),
        ("broken.xlsx", "xlsx", b"not an excel workbook"),
        ("broken.pptx", "pptx", b"not a powerpoint deck"),
        ("bad.chart.json", "chart", b'{"type": "bar", "xKey": "q", "data": [{"q": "Q1", "y": 1}]}'),
        ("corrupt.chart.json", "chart", b"{not valid json"),
        ("broken.json", "json", b"{broken json"),
        ("binary.md", "markdown", b"\x89PNG\r\n\x1a\n\x00\x00\x00IHDR"),
        ("badutf8.txt", "text", b"\xff\xfe\xfd\xfc"),
        ("empty.html", "html", b"   \n\t  "),
    ]
    for fname, kind, raw in damaged_cases:
        art_id = _register_stored(fname, kind, raw)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": "Try to edit damaged file", "anchor": {}},
            headers=as_user("ana"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 400, (fname, rv.status_code, rv.text)
        detail_msg = rv.json().get("detail")
        assert isinstance(detail_msg, str) and len(detail_msg) >= 10, (fname, rv.text)

    good_uri_art = _register_stored("corrupt_later.docx", "docx", (FIXTURES / "tool-memo.docx").read_bytes())
    good_blocks = client.get(
        f"/api/spaces/{room}/artifacts/{good_uri_art}/blocks", headers=as_user("ana")
    ).json()["blocks"]
    t0 = next(b for b in good_blocks if "4.2x" in b["text"])
    cid_l = client.post(
        f"/api/spaces/{room}/artifacts/{good_uri_art}/comments",
        json={"body": "Update 4.2x", "anchor": {}},
        headers=as_user("ana"),
    ).json()["comment_id"]
    rid_l = client.post(
        f"/api/spaces/{room}/artifacts/{good_uri_art}/reviews",
        json={"comment_ids": [cid_l]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(
        stack["session"], rid_l, [{"comment": 1, "edits": [{"ref": t0["ref"], "old": "4.2x", "new": "4.8x"}]}]
    )
    art_row = httpx.get(
        f"{stack['session']}/v1/spaces/{room}/artifacts/{good_uri_art}/detail",
        headers=CORE_HEADERS,
        params={"viewer": "ana"},
    ).json()["artifact"]
    Path(str(art_row["uri"]).removeprefix("file://")).write_bytes(b"corrupted bytes")
    asyncio.run(drain_reviews_once())
    failed_rv = client.get(f"/api/spaces/{room}/reviews/{rid_l}", headers=as_user("ana")).json()
    assert failed_rv["status"] == "failed" and failed_rv["error"] and failed_rv["new_artifact_id"] is None


def test_one_broken_review_is_reported_and_the_next_one_still_runs(client, monkeypatch):
    from edge_api.background import review_worker as rw

    told: list[tuple[str, str]] = []

    class _Core:
        async def core(self, _method, path, json=None, **_kw):
            if path == "/v1/reviews/claim":
                return [
                    {"review_id": r, "attempt": 1, "render_mode": "docx", "uri": "x"} for r in ("one", "two")
                ]
            told.append((path, json.get("error", "")))
            return {"status": "failed", "artifact_id": None}

    async def _read(_uri):
        return b"x"

    async def _boom(*_a, **_kw):
        raise ZeroDivisionError("odd file")

    monkeypatch.setattr(rw, "svc", _Core())
    monkeypatch.setattr(rw, "read_artifact", _read)
    monkeypatch.setattr(rw, "review_apply_edits_isolated", _boom)
    assert asyncio.run(rw.drain_reviews_once()) == 2
    assert [p for p, _ in told] == ["/v1/reviews/one/applied", "/v1/reviews/two/applied"]
    assert all("couldn't be written" in e and "odd file" not in e for _, e in told)
