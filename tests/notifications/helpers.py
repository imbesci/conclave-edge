"""Integration tests for edge-api notifications, live personal stream, and the Teams chat adapter."""

from __future__ import annotations

import os
import time
from contextlib import contextmanager


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _run_job_until_drained(name: str) -> None:
    from session_svc.app import db
    from session_svc.automation.jobs import run_job

    for _ in range(25):
        res = run_job(db, name)
        if res is None:
            time.sleep(0.05)
            continue
        if not res:
            return


@contextmanager
def _env(overrides: dict[str, str | None]):
    saved = {k: os.environ.get(k) for k in overrides}
    try:
        for k, v in overrides.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        yield
    finally:
        for k, prev in saved.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev
