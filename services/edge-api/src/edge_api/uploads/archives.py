from __future__ import annotations

import io
import zipfile
import zlib
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from edge_api.uploads.limits import MAX_OOXML_ENTRIES, MAX_OOXML_UNCOMPRESSED


def validate_ooxml_header(path: Path, kind: str) -> None:
    """Fast ZIP structure check (entry count, path traversal, uncompressed header bound) without parsing XML."""
    zf = _open_ooxml_zip(path, kind.upper())
    zf.close()


def _read_zip_member_bounded(zf: zipfile.ZipFile, name: str, budget: list[int], label: str) -> bytes:
    """Decompress a single ZIP member with a strict running byte budget (guards spoofed ZIP headers)."""
    buf = bytearray()
    with zf.open(name, "r") as fh:
        while True:
            chunk = fh.read(65_536)
            if not chunk:
                break
            budget[0] -= len(chunk)
            if budget[0] < 0:
                raise ValueError(f"{label} uncompressed content exceeds safety limit")
            buf.extend(chunk)
    return bytes(buf)


def _open_ooxml_zip(source: Path | io.BytesIO | bytes | bytearray, label: str) -> zipfile.ZipFile:
    if isinstance(source, (bytes, bytearray)):
        source = io.BytesIO(source)
    if isinstance(source, Path):
        with open(source, "rb") as fh:
            head = fh.read(4)
    else:
        pos = source.tell()
        head = source.read(4)
        source.seek(pos)
    if not head.startswith(b"PK\x03\x04"):
        raise ValueError(f"file does not have a valid {label}/ZIP header")
    try:
        zf = zipfile.ZipFile(source)
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise ValueError(f"invalid {label} archive") from exc
    infos = zf.infolist()
    if len(infos) > MAX_OOXML_ENTRIES:
        zf.close()
        raise ValueError(f"{label} archive has too many entries")
    total_uncomp = 0
    for info in infos:
        if info.filename.startswith("/") or ".." in Path(info.filename).parts:
            zf.close()
            raise ValueError(f"{label} archive contains unsafe paths")
        total_uncomp += info.file_size
        if total_uncomp > MAX_OOXML_UNCOMPRESSED:
            zf.close()
            raise ValueError(f"{label} uncompressed content exceeds safety limit")
    return zf


@contextmanager
def opened_ooxml(source: Path | io.BytesIO, label: str) -> Iterator[zipfile.ZipFile]:
    """An Office file open for reading. Damage found at any point while it is read is reported as a ``ValueError``."""
    zf = _open_ooxml_zip(source, label)
    try:
        with zf:
            yield zf
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported {label} archive: {exc}") from exc
