from __future__ import annotations

import os
import re
import stat
import time
from pathlib import Path
from typing import IO

from fastapi import HTTPException

from edge_api.file_sources.entries import FOLDER_LIMIT, entry
from edge_api.uploads.limits import MAX_UPLOAD_BYTES

SEARCH_HITS, SEARCH_SECONDS = 200, 6


def _folders_first(items: list[dict]) -> list[dict]:
    return sorted(
        items,
        key=lambda e: (
            not e["folder"],
            [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", e["name"].lower())],
        ),
    )


def share_roots() -> list[Path]:
    return [
        Path(p).resolve()
        for p in os.environ.get("CONCLAVE_FILE_SHARE_ROOTS", "").split(":")
        if p.startswith("/")
    ]


def folder_problem(path: str) -> str:
    """Why this folder can't be used from here, or '' when it can."""
    roots = share_roots()
    if not roots:
        return "Network folders are off. Whoever runs Conclave sets CONCLAVE_FILE_SHARE_ROOTS to the mounted folders to allow"
    real = Path(path).resolve()
    if not any(real.is_relative_to(r) for r in roots):
        return f"Outside the folders that may be used ({', '.join(map(str, roots))})"
    try:
        os.scandir(real).close()
    except OSError:
        return "This folder isn't there, or can't be opened"
    return ""


def _inside(base: str, at: str) -> tuple[Path, Path]:
    """The source's own folder and what ``at`` is in it, with links followed: never anything outside it."""
    root = Path(base).resolve()
    if folder_problem(base):
        raise HTTPException(
            409, "This folder can't be opened right now. Tell whoever looks after Connectors."
        )
    parts = [p for p in at.split("/") if p]
    if "\0" in at or any(p.startswith(".") for p in parts):
        raise HTTPException(404, "no such file or folder")
    try:
        target = root.joinpath(*parts).resolve()
    except (OSError, RuntimeError) as exc:
        raise HTTPException(404, "no such file or folder") from exc
    if not target.is_relative_to(root) or any(p.startswith(".") for p in target.relative_to(root).parts):
        raise HTTPException(404, "no such file or folder")
    return root, target


def _folder_entry(root: Path, item: os.DirEntry, where: str = "") -> dict | None:
    if item.name.startswith((".", "~$")) or item.name in ("Thumbs.db", "desktop.ini"):
        return None
    try:
        if item.is_symlink() and not Path(item.path).resolve().is_relative_to(root):
            return None
        info = item.stat()
    except (OSError, RuntimeError):
        return None
    folder = stat.S_ISDIR(info.st_mode)
    if not folder and not stat.S_ISREG(info.st_mode):
        return None
    changed = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(info.st_mtime))
    at = os.path.relpath(item.path, root)
    return entry(
        at, item.name, folder=folder, size=None if folder else info.st_size, changed=changed, where=where
    )


def _browse_folder(base: str, at: str, q: str) -> dict:
    root, here = _inside(base, at)
    items: list[dict] = []
    words = q.lower().split()
    until, waiting = time.monotonic() + SEARCH_SECONDS, [here]
    while waiting and len(items) < (SEARCH_HITS if words else FOLDER_LIMIT) and time.monotonic() < until:
        folder = waiting.pop(0)
        try:
            with os.scandir(folder) as found:
                for item in found:
                    where = str(folder.relative_to(root)) if words and folder != root else ""
                    if (e := _folder_entry(root, item, where)) is None:
                        continue
                    if words and e["folder"] and not item.is_symlink():
                        waiting.append(Path(item.path))
                    if all(w in item.name.lower() for w in words):
                        items.append(e)
        except OSError as exc:
            if not words:
                raise HTTPException(404, "This folder can't be opened.") from exc
    return {"items": _folders_first(items)[: SEARCH_HITS if words else FOLDER_LIMIT], "more": None}


def _open_inside(root: Path, target: Path) -> int:
    """Open a file one folder at a time without following links, so one put there since it was checked is refused."""
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    here = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        *folders, name = target.relative_to(root).parts
        for folder in folders:
            deeper = os.open(folder, flags | os.O_DIRECTORY, dir_fd=here)
            os.close(here)
            here = deeper
        return os.open(name, flags, dir_fd=here)
    finally:
        os.close(here)


def _copy_from_folder(base: str, at: str, into: IO[bytes]) -> str:
    root, target = _inside(base, at)
    if target.is_dir():
        raise HTTPException(400, "Choose a file, not a folder.")
    try:
        with open(_open_inside(root, target), "rb") as src:
            info = os.fstat(src.fileno())
            if not stat.S_ISREG(info.st_mode):
                raise HTTPException(400, "Choose a file, not a folder.")
            if info.st_size > MAX_UPLOAD_BYTES:
                raise HTTPException(413, f"This file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
            while block := src.read(1024 * 1024):
                into.write(block)
    except OSError as exc:
        raise HTTPException(404, "This file can't be opened.") from exc
    return target.name
