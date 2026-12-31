"""The edge as a person's browser sees it."""

from __future__ import annotations

import io
import zipfile

from tests.helpers import as_user

_DOCX_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


_XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _zip_bytes(entries: dict[str, bytes | str], *, compress: bool = False) -> bytes:
    buf = io.BytesIO()
    comp = zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED
    with zipfile.ZipFile(buf, "w", compression=comp) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _xml_docx(doc_xml: bytes | str, *, compress: bool = False) -> bytes:
    return _zip_bytes({"word/document.xml": doc_xml}, compress=compress)


def _upload(
    client,
    space_id: str,
    name: str,
    data: bytes,
    who: str = "ana",
    *,
    mime: str = "application/octet-stream",
    **form: str,
):
    return client.post(
        f"/api/spaces/{space_id}/files",
        files={"file": (name, data, mime)},
        data=form or None,
        headers=as_user(who),
    )


def _intern_label(stack: dict, **spec: list[str]) -> int:
    return stack["core"].post(f"{stack['policy']}/v1/labels:intern", json=spec).json()["label_id"]


def _create_approval(
    stack: dict, task_id: str, *, args_digest: str, summary: dict, tool: str = "actions.email_send"
) -> dict:
    return (
        stack["core"]
        .post(
            f"{stack['session']}/v1/approvals",
            json={"task_id": task_id, "tool": tool, "args_digest": args_digest, "summary": summary},
        )
        .json()
    )


def _deliver_labeled(
    stack: dict,
    space_id: str,
    who: str,
    label_id: int,
    object_ref: str,
    text: str,
    *,
    prompt: str | None = None,
) -> str:
    core, s = stack["core"], stack["session"]
    tid = core.post(
        f"{s}/v1/tasks", json={"space_id": space_id, "requested_by": who, "agent_role": "lead"}
    ).json()["task_id"]
    if prompt is not None:
        core.post(
            f"{s}/v1/spaces/{space_id}/messages",
            json={"author": who, "kind": "task", "body": {"prompt": prompt}, "task_id": tid},
        ).raise_for_status()
    core.post(
        f"{s}/v1/tasks/{tid}/reads",
        json={"server": "store1", "items": [{"label_id": label_id, "object_ref": object_ref}]},
    ).raise_for_status()
    return core.post(f"{s}/v1/tasks/{tid}/deliver", json={"body": {"text": text}}).json()["message_id"]
