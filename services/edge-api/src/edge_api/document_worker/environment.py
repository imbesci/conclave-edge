from __future__ import annotations

import asyncio
import logging
import os
import weakref
from pathlib import Path

log = logging.getLogger("conclave.edge.doc_worker")


_SRC_ROOT = str(Path(__file__).resolve().parents[2])


_SAFE_ENV_KEYS = frozenset(
    {
        "PATH",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "TMPDIR",
        "HOME",
        "VIRTUAL_ENV",
        "TESSDATA_PREFIX",
        "CONCLAVE_READ_SCANS",
        "CONCLAVE_SCAN_MINUTES",
    }
)


_INTERACTIVE_CONCURRENCY = max(1, min(int(os.environ.get("CONCLAVE_DOC_WORKER_CONCURRENCY", "4")), 8))


_BACKGROUND_CONCURRENCY = max(1, min(int(os.environ.get("CONCLAVE_FILE_READER_CONCURRENCY", "2")), 4))


_INTERACTIVE_WAIT_TIMEOUT = float(os.environ.get("CONCLAVE_DOC_WORKER_WAIT_TIMEOUT", "15"))


_DEFAULT_TIMEOUT = float(os.environ.get("CONCLAVE_DOC_WORKER_TIMEOUT", "60"))


_POOL_MAX_IDLE = max(1, min(_INTERACTIVE_CONCURRENCY, 4))


_POOL_READY_TIMEOUT = 15.0


_MAX_FSIZE_BYTES = 256 * 1024 * 1024


_MAX_AS_BYTES = 1536 * 1024 * 1024


_MAX_STDOUT_BYTES = 64 * 1024 * 1024


_MAX_STDERR_BYTES = 256 * 1024


_MAX_OUTPUT_FILE_BYTES = 100 * 1024 * 1024


_sems_by_loop: weakref.WeakKeyDictionary[
    asyncio.AbstractEventLoop, tuple[asyncio.Semaphore, asyncio.Semaphore]
] = weakref.WeakKeyDictionary()
