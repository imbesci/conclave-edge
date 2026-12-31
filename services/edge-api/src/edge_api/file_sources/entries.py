from __future__ import annotations

from pathlib import Path

from fastapi import HTTPException

from edge_api.uploads.limits import ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES

PAGE = 200


FOLDER_LIMIT = 2000


class SignInAgain(HTTPException):
    def __init__(self) -> None:
        super().__init__(409, "Your Microsoft sign-in has ended. Sign in again to go on.")


def entry(
    at: str, name: str, *, folder: bool, size: int | None = None, changed: str | None = None, where: str = ""
) -> dict:
    ext = Path(name).suffix.lower()
    problem = ""
    if not folder:
        if ext not in ALLOWED_EXTENSIONS:
            problem = "This kind of file can't be read"
        elif size is not None and size > MAX_UPLOAD_BYTES:
            problem = f"Larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB"
    return {
        "at": at,
        "name": name,
        "folder": folder,
        "size": size,
        "changed": changed,
        "where": where,
        "problem": problem,
    }
