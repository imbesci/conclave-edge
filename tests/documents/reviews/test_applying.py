from __future__ import annotations

import asyncio
import io
import json

import docx
import openpyxl
from edge_api.office.docx_review import changes

from tests.documents.reviews.helpers import FIXTURES, _answer_review, _make_inline
from tests.helpers import as_user, create_room


def test_docx_comments_apply_tracked_changes_and_settle_e2e(client, stack):
    room = create_room(client, "ana", "DOCX Review", ["ben"])

    doc_bytes = (FIXTURES / "tool-memo.docx").read_bytes()
    up = client.post(
        f"/api/spaces/{room}/files",
        files={
            "file": (
                "memo.docx",
                doc_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        headers=as_user("ana"),
    )
    assert up.status_code == 201, up.text
    art_id = up.json()["artifact_id"]

    blocks = client.get(f"/api/spaces/{room}/artifacts/{art_id}/blocks", headers=as_user("ana")).json()[
        "blocks"
    ]
    target = next(b for b in blocks if "4.2x" in b["text"])

    c1 = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={
            "body": "Update leverage to 4.8x @ben",
            "anchor": {"kind": "paragraph", "ref": target["ref"], "quote": target["text"]},
        },
        headers=as_user("ana"),
    )
    assert c1.status_code == 201, c1.text
    cid1 = c1.json()["comment_id"]

    rep = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Confirmed from Q4 model.", "reply_to": cid1},
        headers=as_user("ben"),
    )
    assert rep.status_code == 201, rep.text

    assert (
        client.patch(
            f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
            json={"body": "nope"},
            headers=as_user("ben"),
        ).status_code
        == 403
    )
    patched = client.patch(
        f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
        json={"body": "Update leverage to 4.8x per Q4 model @ben"},
        headers=as_user("ana"),
    )
    assert patched.status_code == 200 and patched.json()["edited_at"]

    assert (
        client.get(f"/api/spaces/{room}/artifacts/{art_id}/comments", headers=as_user("chloe")).status_code
        == 404
    )

    rv = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/reviews",
        json={"comment_ids": [cid1], "instruction": "Apply cleanly", "role": "lead"},
        headers=as_user("ana"),
    )
    assert rv.status_code == 201, rv.text
    rid = rv.json()["review_id"]
    _answer_review(
        stack["session"],
        rid,
        [{"comment": 1, "edits": [{"ref": target["ref"], "old": "4.2x", "new": "4.8x"}]}],
    )
    from edge_api.background.review_worker import drain_reviews_once

    processed = asyncio.run(drain_reviews_once())
    assert processed >= 1

    done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ben")).json()
    assert done["status"] == "done" and done["new_version"] == 2, done
    v2_id = done["new_artifact_id"]

    tc = client.get(f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes", headers=as_user("ben")).json()[
        "changes"
    ]
    assert len(tc) >= 1 and any("4.8x" in c["after"] for c in tc), tc

    settled = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "accept", "remove_comments": True},
        headers=as_user("ben"),
    )
    assert settled.status_code == 201, settled.text
    v3_id = settled.json()["artifact"]["artifact_id"]
    assert settled.json()["artifact"]["version"] == 3
    assert (
        client.get(f"/api/spaces/{room}/artifacts/{v3_id}/tracked-changes", headers=as_user("ana")).json()[
            "changes"
        ]
        == []
    )

    stale = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "reject", "only_if_latest": True},
        headers=as_user("ana"),
    )
    assert stale.status_code == 409 and stale.json()["detail"]["error"] == "newer_version"

    raw_v3 = client.get(f"/api/artifacts/{v3_id}", headers=as_user("ana")).content
    parsed = docx.Document(io.BytesIO(raw_v3))
    full_text = "\n".join(p.text for p in parsed.paragraphs)
    assert "4.8x" in full_text and changes.list_changes(raw_v3) == []


def test_xlsx_and_pptx_apply_comments_through_worker(client, stack):
    room = create_room(client, "ana", "Office Review", ["ben"])

    xlsx_bytes = (FIXTURES / "tool-model.xlsx").read_bytes()
    x_id = client.post(
        f"/api/spaces/{room}/files",
        files={
            "file": (
                "model.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        headers=as_user("ana"),
    ).json()["artifact_id"]
    x_blocks = client.get(f"/api/spaces/{room}/artifacts/{x_id}/blocks", headers=as_user("ana")).json()[
        "blocks"
    ]
    num_cell = next(b for b in x_blocks if b["text"] == "25")
    sheet_name, cell_ref = num_cell["ref"].split("!")
    xc = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/comments",
        json={
            "body": "Change to 30",
            "anchor": {"kind": "cell", "sheet": sheet_name, "range": cell_ref, "quote": "25"},
        },
        headers=as_user("ben"),
    ).json()["comment_id"]
    x_rid = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/reviews",
        json={"comment_ids": [xc]},
        headers=as_user("ana"),
    ).json()["review_id"]
    from edge_api.background.review_worker import drain_reviews_once

    _answer_review(
        stack["session"],
        x_rid,
        [{"comment": 1, "edits": [{"ref": num_cell["ref"], "old": "25", "new": "30"}]}],
    )
    asyncio.run(drain_reviews_once())
    x_done = client.get(f"/api/spaces/{room}/reviews/{x_rid}", headers=as_user("ana")).json()
    assert x_done["status"] == "done"
    wb = openpyxl.load_workbook(
        io.BytesIO(client.get(f"/api/artifacts/{x_done['new_artifact_id']}", headers=as_user("ana")).content)
    )
    assert wb[sheet_name][cell_ref].value == 30

    pptx_bytes = (FIXTURES / "tool-deck.pptx").read_bytes()
    p_id = client.post(
        f"/api/spaces/{room}/files",
        files={
            "file": (
                "deck.pptx",
                pptx_bytes,
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            )
        },
        headers=as_user("ana"),
    ).json()["artifact_id"]
    p_blocks = client.get(f"/api/spaces/{room}/artifacts/{p_id}/blocks", headers=as_user("ana")).json()[
        "blocks"
    ]
    p_first = p_blocks[0]
    pc = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/comments",
        json={
            "body": "Update heading",
            "anchor": {"kind": "slide", "slide": 1, "quote": p_first["text"][:40]},
        },
        headers=as_user("ben"),
    ).json()["comment_id"]
    p_rid = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/reviews",
        json={"comment_ids": [pc]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(
        stack["session"],
        p_rid,
        [
            {
                "comment": 1,
                "edits": [{"ref": p_first["ref"], "old": p_first["text"], "new": "Revised Q4 Deck"}],
            }
        ],
    )
    asyncio.run(drain_reviews_once())
    p_done = client.get(f"/api/spaces/{room}/reviews/{p_rid}", headers=as_user("ana")).json()
    assert p_done["status"] == "done" and p_done["new_version"] == 2


def test_direct_edits_compare_and_conflict_detection(client, stack):
    room = create_room(client, "ana", "Direct Edit", ["ben"])

    md_id = _make_inline(stack["session"], room, "ana", "# Memo\n\nLeverage is 4.2x.\n", "markdown", "Memo")
    v2 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.5x.\n", "note": "Ben update"},
        headers=as_user("ben"),
    )
    assert v2.status_code == 201 and v2.json()["version"] == 2
    v2_id = v2.json()["artifact_id"]

    conflict = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_user("ana"),
    )
    assert conflict.status_code == 409 and conflict.json()["detail"]["artifact_id"] == v2_id

    cmp = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/compare",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_user("ana"),
    )
    assert cmp.status_code == 200 and cmp.json()["identical"] is False
    v3 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n", "overwrite": True},
        headers=as_user("ana"),
    )
    assert v3.status_code == 201 and v3.json()["version"] == 3

    chart_spec = {
        "type": "bar",
        "title": "Leverage",
        "xKey": "year",
        "series": [{"key": "lev", "label": "Net leverage"}],
        "data": [{"year": "FY24", "lev": 4.2}],
    }
    ch_id = _make_inline(stack["session"], room, "ana", json.dumps(chart_spec), "chart", "Leverage")
    bad_chart = client.post(
        f"/api/spaces/{room}/artifacts/{ch_id}/edits",
        json={"content": json.dumps({**chart_spec, "data": [{"year": "FY24", "lev": "bad"}]})},
        headers=as_user("ana"),
    )
    assert bad_chart.status_code == 400
    good_chart = client.post(
        f"/api/spaces/{room}/artifacts/{ch_id}/edits",
        json={"content": json.dumps({**chart_spec, "title": "Updated Leverage"})},
        headers=as_user("ana"),
    )
    assert good_chart.status_code == 201 and good_chart.json()["version"] == 2

    up_md = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("notes.md", b"# Notes\n\nInitial line.\n", "text/markdown")},
        headers=as_user("ana"),
    ).json()["artifact_id"]
    ed_md = client.post(
        f"/api/spaces/{room}/artifacts/{up_md}/edits",
        json={"content": "# Notes\n\nEdited line.\n", "note": "Direct edit"},
        headers=as_user("ben"),
    )
    assert ed_md.status_code == 201 and ed_md.json()["version"] == 2
    assert (
        b"Edited line."
        in client.get(f"/api/artifacts/{ed_md.json()['artifact_id']}", headers=as_user("ana")).content
    )
