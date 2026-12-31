"""Env-stripped, non-dumpable, resource-capped subprocess worker for untrusted Office/PDF parsing and editing.

Running ``openpyxl``, ``lxml``, ``pypdf``, and Office XML mutators inside disposable single-use child processes whose
environment is stripped of secrets (with ``PR_SET_DUMPABLE=0`` on both parent and child, bounded pipe/file reads,
``O_NOFOLLOW`` output reads, isolated per-job temp dirs, and OS CPU/FSIZE/AS limits) keeps parser crashes, memory
spikes, and env/proc-environ reads out of the web process. Note: the child currently shares the container UID and
filesystem with ``edge-api`` (so file-mounted secrets such as ``/var/run/secrets/conclave/token`` remain reachable by a
compromised parser until deployed under a separate UID or dedicated pod/service boundary).

A bounded pool of pre-warmed single-use isolated worker processes eliminates ~140ms Python cold-start per document
operation: every pre-warmed child serves **exactly one job** and exits immediately after writing its response while the
pool spawns a fresh replacement process in the background up to the pool size, preventing any cross-tenant state reuse,
cumulative ``RLIMIT_CPU`` exhaustion, cross-job stderr bleed, or peak-memory retention.
Set ``CONCLAVE_DOC_WORKER_POOL=0`` to disable pre-warming and spawn on demand for every call.
"""

from __future__ import annotations

import threading

_LIVE_POOL_PIDS: set[int] = set()


_LIVE_POOL_PIDS_LOCK = threading.Lock()
