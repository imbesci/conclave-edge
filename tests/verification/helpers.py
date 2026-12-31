"""Edge API tests for verified answers, settings, send gates, Excel formula checks, desk sign-off, reports, and model quality."""

from __future__ import annotations

import io

import openpyxl

from tests.helpers import minimal_xlsx


def _xlsx_bytes(wb: openpyxl.Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _flawed_pnl_xlsx(typed_over: int = 999, *, incomplete_sum: bool = False) -> bytes:
    """Build a 9-row P&L workbook (B10:C18) with a typed-over cell in C14 and optional incomplete SUM in C19."""
    rows: list[list] = [[None] for _ in range(9)]
    for r in range(10, 19):
        rows.append([None, r * 10, typed_over if r == 14 else f"=B{r}*2"])
    if incomplete_sum:
        rows.append([None, None, "=SUM(C10:C17)"])
    return minimal_xlsx({"P&L": rows})


def _run_core_jobs(*names: str) -> None:
    from session_svc.app import db
    from session_svc.automation.jobs import run_job

    for name in names:
        run_job(db, name)


def _turn_on_answer_checks() -> None:
    from session_svc.app import db

    with db.tx() as conn:
        conn.execute(
            "update feature_flag set default_enabled = true where feature_key = 'verification.answers'"
        )


def _free_label(stack) -> int:
    return (
        stack["core"]
        .post(f"{stack['policy']}/v1/labels:intern", json={"all_of": [], "any_of": []})
        .json()["label_id"]
    )


def _ensure_checker(stack) -> None:
    stack["core"].post(
        f"{stack['session']}/v1/agent-definitions",
        json={"role": "checker", "version": 2, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()


def _add_doc_read(stack, task_id: str, label_id: int, doc_id: str, title: str, text: str) -> None:
    stack["core"].post(
        f"{stack['session']}/v1/tasks/{task_id}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "label_id": label_id,
                    "object_ref": f"{doc_id}#0",
                    "evidence": {
                        "kind": "passage",
                        "doc_id": doc_id,
                        "chunk_id": f"{doc_id}#0",
                        "title": title,
                        "text": text,
                    },
                }
            ],
        },
    ).raise_for_status()


def _settle_checker_launches(stack, claims: list[dict], *, require_one: bool = False) -> None:
    claimed = stack["core"].post(f"{stack['session']}/v1/launches/claim", json={"limit": 20}).json()
    if require_one:
        assert len(claimed) >= 1
    for item in claimed:
        stack["core"].post(
            f"{stack['session']}/v1/tasks/{item['task_id']}/result",
            json={"result": {"claims": claims}},
        ).raise_for_status()
