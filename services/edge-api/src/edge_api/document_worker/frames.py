from __future__ import annotations


class DocWorkerError(RuntimeError):
    """Infrastructure/worker failure (timeout, OOM/SIGKILL, busy queue, pipe/output error) — never a corrupt user file."""


class _FrameOverflowError(DocWorkerError):
    pass


class _WorkerDeadBeforeSendError(DocWorkerError):
    """Raised only when a pre-warmed worker exited or closed stdin BEFORE receiving a job request."""
