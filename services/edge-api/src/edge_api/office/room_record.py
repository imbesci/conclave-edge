"""A room's record as one zip: the conversation as a page to read, the same as data, and every file.

It holds exactly what the person exporting may read. The zip is made while it is sent, so its size costs neither memory
nor disk here. ``Contents.csv`` comes last and lists every file with its SHA-256, so the copy can be checked later.
"""

from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import logging
import zipfile
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from html import escape
from pathlib import Path
from typing import Any
from urllib.parse import quote

from edge_api.clients.artifact_storage import open_artifact
from edge_api.deps import svc
from edge_api.office.grid_excel.workbook import build_grid_workbook
from edge_api.uploads.names import sanitize_filename

log = logging.getLogger("conclave.edge.room_record")

_PACKED = {".zip", ".pdf", ".docx", ".xlsx", ".pptx", ".potx", ".png", ".jpg", ".jpeg"}

_LEFT_OUT = "Left out: it couldn't be read"

_STYLE = """
:root{color-scheme:light}body{font:15px/1.55 system-ui,sans-serif;color:#1c1f24;max-width:760px;margin:48px auto;padding:0 24px}
h1{font-size:24px;margin:0 0 4px}header p,time,.by small{color:#666c76}header{border-bottom:1px solid #d9dce1;padding-bottom:20px}
article{padding:18px 0;border-bottom:1px solid #eceef1;break-inside:avoid-page}article.reply{margin-left:32px}
.by{font-weight:600;margin-bottom:4px}.by small,time{font-weight:400;font-size:13px;margin-left:8px}
.text{white-space:pre-wrap;overflow-wrap:anywhere}.event{color:#666c76;font-size:13px;padding:10px 0}ul{margin:8px 0 0;padding-left:20px}
"""


class _Pipe(io.RawIOBase):
    """Where the zip is written; what is there is taken out and sent on."""

    def __init__(self) -> None:
        self.waiting: list[bytes] = []
        self.sent = 0

    def writable(self) -> bool:
        return True

    def write(self, data: Any) -> int:
        block = bytes(data)
        self.waiting.append(block)
        self.sent += len(block)
        return len(block)

    def tell(self) -> int:
        return self.sent

    def take(self) -> bytes:
        out, self.waiting = b"".join(self.waiting), []
        return out


async def _all_messages(space_id: str, viewer: str, thread: str | None = None) -> list[dict]:
    pages: list[list[dict]] = []
    params: dict[str, Any] = {
        "viewer": viewer,
        "limit": 200,
        **({"thread_root_id": thread} if thread else {}),
    }
    while True:
        got = await svc.core("GET", f"/v1/spaces/{quote(space_id, safe='')}/messages/page", params=params)
        pages.append(got["messages"])
        if not got.get("older"):
            return [m for page in reversed(pages) for m in page]
        params["before"] = got["older"]


def _replies(message: dict) -> int:
    return int(message.get("reply_count") or (message.get("thread") or {}).get("reply_count") or 0)


def _asked(spec: dict, number: str = "") -> list[str]:
    """A question as lines of text, with what could be chosen."""
    lines = [f"{number}{spec.get('question') or ''}"]
    if spec.get("why"):
        lines.append(f"Why: {spec['why']}")
    if spec.get("kind") == "yes_no":
        lines.append(f"- {spec.get('yes_label') or 'Yes'}\n- {spec.get('no_label') or 'No'}")
    points = spec.get("points") or []
    for o in spec.get("options") or []:
        lines.append(f"- {o.get('label')}" + (f": {o['description']}" if o.get("description") else ""))
        lines += [f"    {p}: {v}" for p, v in zip(points, o.get("values") or [], strict=False)]
    lines += [
        f"- {a.get('text')}: {a.get('value')} ({a.get('source')})" for a in spec.get("assumptions") or []
    ]
    for n, q in enumerate(spec.get("questions") or [], 1):
        lines += _asked(q, f"{n}. ")
    return lines


_UNANSWERED = {
    "pending": "Not answered yet.",
    "withdrawn": "Closed without an answer: questions were turned off.",
    "cancelled": "Closed without an answer: the run had ended.",
}


def _question_words(body: dict) -> str:
    status, answer = body.get("status"), body.get("answer_text")
    if status == "answered":
        how = "in a message" if body.get("via") == "message" else ""
        said = " ".join(
            x
            for x in ("Answered by", str(body.get("answered_by_name") or body.get("answered_by") or ""), how)
            if x
        )
        end = f"{said} on {_when(body.get('settled_at'))}:\n{answer}"
    elif status == "expired":
        end = (
            f"Nobody answered in time. The agent went on with:\n{answer}"
            if answer
            else "Nobody answered in time."
        )
    else:
        end = _UNANSWERED.get(str(status), "")
    return "\n".join([*_asked(body.get("spec") or {}), "", end])


def _words(message: dict) -> str:
    body = message.get("body") or {}
    if message["kind"] == "question":
        return _question_words(body)
    if message["kind"] == "task":
        return str(body.get("prompt") or "")
    if message["kind"] == "approval":
        about = [body.get("action") or body.get("tool"), body.get("subject"), body.get("preview")]
        return "\n".join(
            str(x) if isinstance(x, str) else json.dumps(x, ensure_ascii=False) for x in about if x
        )
    return "\n\n".join(str(body[k]) for k in ("text", "figure_notes") if body.get(k))


_KINDS = {"agent": "Answer", "task": "Request", "approval": "Approval", "question": "Question"}


def _when(value: Any) -> str:
    try:
        return datetime.fromisoformat(str(value)).astimezone(UTC).strftime("%-d %B %Y, %H:%M UTC")
    except ValueError:
        return str(value or "")


def _page(
    space: dict,
    messages: list[dict],
    names: dict[str, str],
    paths: dict[str, str],
    who: str,
    notes: list[dict],
) -> str:
    parts = []
    for m in messages:
        when = f"<time>{escape(_when(m.get('created_at')))}</time>"
        if m["kind"] == "event":
            parts.append(f'<div class="event">{escape(_words(m))}{when}</div>')
            continue
        body = m.get("body") or {}
        name = (
            "Conclave"
            if m["kind"] in ("agent", "question")
            else names.get(m["author"], body.get("author_name") or m["author"])
        )
        kind = f"<small>{_KINDS[m['kind']]}</small>" if m["kind"] in _KINDS else ""
        ids = [
            a.get("artifact_id")
            for a in (body.get("attachments") or []) + (body.get("artifacts") or [])
            if isinstance(a, dict)
        ]
        files = "".join(
            f'<li><a href="{escape(quote(paths[i]))}">{escape(Path(paths[i]).name)}</a></li>'
            for i in dict.fromkeys(ids)
            if i in paths
        )
        parts.append(
            f'<article{" class=reply" if m.get("thread_root_id") else ""}><div class="by">{escape(str(name))}{kind}{when}</div>'
            f'<div class="text">{escape(_words(m))}</div>{f"<ul>{files}</ul>" if files else ""}</article>'
        )
    noted = "".join(
        f'<article><div class="by">{escape(str(n.get("title") or "Note"))}<time>{escape(_when(n.get("created_at")))}</time></div>'
        f'<div class="text">{escape(str(n.get("body") or ""))}</div></article>'
        for n in notes
    )
    people = ", ".join(escape(names[m]) for m in names)
    title = escape(str(space.get("name") or "Chat"))
    return (
        f'<!doctype html><html lang="en"><meta charset="utf-8"><title>{title}</title><style>{_STYLE}</style>'
        f"<header><h1>{title}</h1><p>People: {people}</p><p>Exported by {escape(who)} on {_when(datetime.now(UTC).isoformat())}. "
        f"It holds what they could read.</p></header>{''.join(parts)}{f'<h1>Notes</h1>{noted}' if notes else ''}</html>"
    )


async def _load_notes(user: str, contents, quoted_space, space_id) -> list[dict]:
    try:
        return await svc.core(
            "GET", f"/v1/spaces/{quoted_space}/memories", params={"viewer": user, "limit": 200}
        )
    except Exception as exc:
        log.warning("left the notes out of the record of %s: %s", space_id, exc)
        contents.append(("Notes", "", "", _LEFT_OUT))
        return []


def place(taken, folder: str, name: str) -> str:
    """A path in the zip that nothing else has: a second file of a name becomes "Name (2).pdf"."""
    clean, n = Path(sanitize_filename(name, "file")), 1
    path = f"{folder}/{clean}"
    while path.lower() in taken:
        n += 1
        path = f"{folder}/{clean.stem} ({n}){clean.suffix}"
    taken.add(path.lower())
    return path


async def _threaded_messages(space: dict, user: str, space_id, top):
    threaded_roots = [m["message_id"] for m in top if _replies(m)]
    replies_by_root: dict[str, list[dict]] = {}
    if threaded_roots:
        thread_sem = asyncio.Semaphore(8)

        async def _load_thread(root_id: str) -> tuple[str, list[dict]]:
            async with thread_sem:
                rows = await _all_messages(space_id, user, root_id)
                return root_id, [r for r in rows if r["message_id"] != root_id]

        for root_id, thread_msgs in await asyncio.gather(*(_load_thread(rid) for rid in threaded_roots)):
            replies_by_root[root_id] = thread_msgs

    messages: list[dict] = []
    for m in top:
        messages.append(m)
        if m["message_id"] in replies_by_root:
            messages.extend(replies_by_root[m["message_id"]])

    names = dict(space.get("member_names") or {})
    missing_pids = [
        pid
        for pid in dict.fromkeys(
            [*space["members"], user, *(m["author"] for m in messages if m["kind"] in ("chat", "task"))]
        )
        if pid not in names
    ]
    if missing_pids:
        for i in range(0, len(missing_pids), 200):
            batch = missing_pids[i : i + 200]
            try:
                rows = await svc.core("GET", "/v1/principals", params={"ids": ",".join(batch)})
                for row in rows or []:
                    if isinstance(row, dict) and row.get("principal_id"):
                        names[row["principal_id"]] = row.get("display_name") or row["principal_id"]
            except Exception as exc:
                log.debug("batch principal lookup skipped in room record %s: %s", space_id, exc)
        for pid in missing_pids:
            names.setdefault(pid, pid)
    return messages, names


def _write_record_files(space: dict, user: str, files, notes, messages, names, paths, write) -> None:
    write("Conversation.html", _page(space, messages, names, paths, names[user], notes).encode())
    keep = ("message_id", "thread_root_id", "kind", "author", "created_at", "body")
    data = {
        "room": {
            k: space.get(k) for k in ("space_id", "name", "kind", "created_at", "closed_at", "closed_by")
        },
        "people": names,
        "exported_by": user,
        "exported_at": datetime.now(UTC).isoformat(),
        "messages": [{k: m.get(k) for k in keep} for m in messages],
        "notes": notes,
        "files": [
            {
                "path": paths[a["artifact_id"]],
                **{k: a.get(k) for k in ("artifact_id", "name", "kind", "version", "created_at")},
            }
            for a in files
        ],
    }
    write("Record.json", json.dumps(data, ensure_ascii=False, indent=1, default=str).encode())


async def room_record(space: dict, user: str) -> AsyncIterator[bytes]:
    """The zip, a block at a time."""
    from edge_api.routes.artifacts_files.access import _authorized_artifact

    space_id = space["space_id"]
    quoted_space = quote(space_id, safe="")
    contents: list[tuple[str, str, str, str]] = []

    top, files, notes = await asyncio.gather(
        _all_messages(space_id, user),
        svc.core("GET", f"/v1/spaces/{quoted_space}/artifacts", params={"viewer": user}),
        _load_notes(user, contents, quoted_space, space_id),
    )

    messages, names = await _threaded_messages(space, user, space_id, top)

    taken: set[str] = set()

    paths = {a["artifact_id"]: place(taken, "Files", a["name"]) for a in reversed(files)}
    pipe = _Pipe()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as zf:

        def write(path: str, data: bytes, about: str = "") -> None:
            zf.writestr(path, data)
            contents.append((path, str(len(data)), hashlib.sha256(data).hexdigest(), about))

        _write_record_files(space, user, files, notes, messages, names, paths, write)
        yield pipe.take()

        ordered_files = list(reversed(files))
        for batch_start in range(0, len(ordered_files), 8):
            file_batch = ordered_files[batch_start : batch_start + 8]
            auth_results = await asyncio.gather(
                *(_authorized_artifact(a["artifact_id"], user) for a in file_batch),
                return_exceptions=True,
            )
            for a, auth_res in zip(file_batch, auth_results, strict=True):
                path = paths[a["artifact_id"]]
                info = zipfile.ZipInfo(path, datetime.now(UTC).timetuple()[:6])
                info.compress_type = (
                    zipfile.ZIP_STORED if Path(path).suffix.lower() in _PACKED else zipfile.ZIP_DEFLATED
                )
                info.external_attr = 0o644 << 16
                digest, size, note = hashlib.sha256(), 0, ""
                try:
                    if isinstance(auth_res, BaseException):
                        raise auth_res
                    art, inline, _, _ = auth_res
                    if inline is not None:
                        write(path, inline)
                        yield pipe.take()
                        continue
                    _, blocks = await open_artifact(art["uri"])
                except Exception as exc:
                    log.warning("left %s out of a room record: %s", a["artifact_id"], exc)
                    contents.append((path, "", "", _LEFT_OUT))
                    continue
                with zf.open(info, "w", force_zip64=True) as out:
                    try:
                        async for block in blocks:
                            digest.update(block)
                            size += len(block)
                            await asyncio.to_thread(out.write, block)
                            yield pipe.take()
                    except Exception as exc:
                        log.warning("only part of %s is in a room record: %s", a["artifact_id"], exc)
                        note = "Incomplete: storage stopped part-way"
                contents.append((path, str(size), digest.hexdigest(), note))

        try:
            grids = await svc.core(
                "GET", "/v1/grids", params={"viewer": user, "space_id": space_id, "limit": 200}
            )
        except Exception as exc:
            log.warning("left the data rooms out of the record of %s: %s", space_id, exc)
            grids = []
            contents.append(("Data rooms", "", "", _LEFT_OUT))
        for g in grids:
            path = place(taken, "Data rooms", f"{str(g.get('title') or 'Data room').replace('/', '-')}.xlsx")
            try:
                payload = await svc.core("POST", f"/v1/grids/{g['grid_id']}/export", json={"viewer": user})
                write(path, await asyncio.to_thread(build_grid_workbook, payload))
            except Exception as exc:
                log.warning("left grid %s out of a room record: %s", g.get("grid_id"), exc)
                contents.append((path, "", "", _LEFT_OUT))
            yield pipe.take()

        table = io.StringIO()
        rows = csv.writer(table)
        rows.writerow(("File", "Bytes", "SHA-256", "Note"))
        rows.writerows(contents)
        zf.writestr("Contents.csv", table.getvalue())
    yield pipe.take()
