"""Reads pages that are pictures: scans, faxes, photographed documents.

The words come back with where each line is on the page, so a citation can be highlighted on the scan itself. The work is
done in a separate process (``python -m edge_api.scanned_pages file.pdf``) that is given no secrets and gives its memory
back when the file is done; a file that crashes it costs that page, not the edge. The models come with the package, so
nothing leaves this machine.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Self

PAGE_SECONDS = 90
START_SECONDS = 60
DPI = 170
MAX_SIDE = 3000  # pixels: a large drawing is read at a lower resolution
MAX_LINES = 1500
MAX_CRASHES = 3


def _minutes(said: str) -> float:
    try:
        return max(1.0, float(said))
    except ValueError:
        return 30.0


FILE_SECONDS = 60 * _minutes(os.environ.get("CONCLAVE_SCAN_MINUTES", ""))  # then the rest of the file's scans are left
MIN_SCORE = 0.5  # below this a line is a smudge or part of a picture, not words


def available() -> bool:
    if os.environ.get("CONCLAVE_READ_SCANS", "1") == "0":
        return False
    return all(importlib.util.find_spec(m) for m in ("rapidocr", "onnxruntime", "pypdfium2"))


@dataclass
class ScannedPage:
    text: str = ""
    lines: list[list[Any]] = field(default_factory=list)  # [text, left, top, width, height], as parts of the page


class PageReader:
    """Reads pages of one file, starting the other process only when there is a page for it. Close it when done."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._proc: subprocess.Popen[str] | None = None
        self._crashes = 0
        self._spent = 0.0

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_exc) -> None:
        self.close()

    def close(self) -> None:
        proc, self._proc = self._proc, None
        if proc is not None:
            proc.kill()
            proc.wait()
            for pipe in (proc.stdin, proc.stdout):
                if pipe:
                    try:
                        pipe.close()
                    except OSError:
                        pass

    @property
    def out_of_time(self) -> bool:
        return self._spent >= FILE_SECONDS

    def _start(self) -> subprocess.Popen[str]:
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT")}
        return subprocess.Popen(
            [sys.executable, "-m", "edge_api.scanned_pages", str(self._path)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            env=env,
        )

    def read(self, page: int, *, unless_text: bool = False) -> ScannedPage | None:
        """The words on ``page`` (from 1), or none if it can't be read. With ``unless_text``, only when a picture covers
        most of the page: a page with a line of real text may be a scan with a stamp, or just a short page."""
        if self._crashes >= MAX_CRASHES:
            return None
        fresh = self._proc is None
        if fresh:
            self._proc = self._start()
        proc = self._proc
        stopper = threading.Timer(PAGE_SECONDS + (START_SECONDS if fresh else 0), proc.kill)
        stopper.start()
        began = time.monotonic()
        try:
            proc.stdin.write(json.dumps({"page": page, "unless_text": unless_text}) + "\n")
            proc.stdin.flush()
            answer = proc.stdout.readline()
        except (OSError, ValueError):
            answer = ""
        finally:
            stopper.cancel()
            self._spent += time.monotonic() - began
        if not answer.endswith("\n"):
            self._crashes += 1
            self.close()
            return None
        got = json.loads(answer)
        return None if got.get("error") else ScannedPage(got.get("text", ""), got.get("lines", []))


# ---------------------------------------------------------------- putting lines in the order they are read

Box = tuple[float, float, float, float, str]  # left, top, right, bottom, text


def _gutter(boxes: list[Box]) -> float | None:
    """The middle of the gap between two columns of running text. A table's columns are read across, so they don't count."""
    if len(boxes) < 12:
        return None
    left, right = min(b[0] for b in boxes), max(b[2] for b in boxes)
    width = right - left
    best = None
    for step in range(35, 66):
        x = left + width * step / 100
        one, two = [b for b in boxes if b[2] <= x], [b for b in boxes if b[0] >= x]
        crossing = len(boxes) - len(one) - len(two)
        if min(len(one), len(two)) < 6 or crossing > len(boxes) * 0.15:
            continue
        full = [sum(b[2] - b[0] for b in side) / len(side) for side in (one, two)]
        if full[0] < 0.6 * (x - left) or full[1] < 0.6 * (right - x):
            continue
        if best is None or crossing < best[0]:
            best = (crossing, x)
    return best[1] if best else None


def _rows(boxes: list[Box]) -> list[list[Box]]:
    rows: list[list[Box]] = []
    for b in sorted(boxes, key=lambda b: (b[1] + b[3]) / 2):
        last = rows[-1] if rows else None
        if last:
            top, bottom = last[0][1], last[0][3]
            overlap = min(bottom, b[3]) - max(top, b[1])
            if overlap > 0.5 * min(bottom - top, b[3] - b[1]):
                last.append(b)
                continue
        rows.append([b])
    return [sorted(r) for r in rows]


def in_reading_order(boxes: list[Box]) -> tuple[list[Box], str]:
    """The lines as somebody would read them, and their text with a blank line between paragraphs."""
    x = _gutter(boxes)
    bands: list[list[Box]] = []
    if x is None:
        bands.append(boxes)
    else:
        rest = sorted(boxes, key=lambda b: b[1])
        across = [b for b in rest if b[0] < x < b[2]]
        for head in [*across, None]:
            until = head[1] if head else float("inf")
            part = [b for b in rest if not b[0] < x < b[2] and b[1] < until]
            rest = [b for b in rest if b not in part and b is not head]
            bands += [[b for b in part if b[2] <= x], [b for b in part if b[0] >= x], [head] if head else []]
    ordered: list[Box] = []
    text = ""
    for band in (b for b in bands if b):
        rows = _rows(band)
        height = sorted(r[0][3] - r[0][1] for r in rows)[len(rows) // 2]
        for i, row in enumerate(rows):
            if text:
                gap = row[0][1] - rows[i - 1][0][3] if i else height
                text += "\n\n" if gap > 0.8 * height else "\n"
            text += "  ".join(b[4] for b in row)
            ordered += row
    return ordered, text


# ---------------------------------------------------------------- the other process

def _turn_back(x: float, y: float, quarter_turns: int) -> tuple[float, float]:
    """Where a point of a page turned by ``quarter_turns`` (against the clock) was before."""
    return [(x, y), (1 - y, x), (1 - x, 1 - y), (y, 1 - x)][quarter_turns]


class _Reader:
    def __init__(self, path: str) -> None:
        import pypdfium2 as pdfium
        from rapidocr import RapidOCR

        self.pdfium = pdfium
        self.pdf = pdfium.PdfDocument(path)
        self.engine = RapidOCR(
            params={
                "Global.log_level": "critical",
                "EngineConfig.onnxruntime.enable_cpu_mem_arena": False,
                "EngineConfig.onnxruntime.intra_op_num_threads": 2,
                "Rec.rec_batch_num": 1,
            }
        )

    def _look(self, image) -> tuple[float, list[tuple[Any, str]]]:
        """How sure the words are on the whole (0 to 1), and each line's corners and text."""
        found = self.engine(image, use_cls=False)
        if found.txts is None:
            return 0.0, []
        lines = [(b, t.strip(), s) for b, t, s in zip(found.boxes, found.txts, found.scores, strict=True) if t.strip()]
        size = sum(len(t) for _, t, _ in lines)
        sure = sum(s * len(t) for _, t, s in lines) / size if size else 0.0
        return float(sure), [(b, t) for b, t, s in lines if s >= MIN_SCORE]

    def _mostly_picture(self, page) -> bool:
        w, h = page.get_size()
        for obj in page.get_objects(filter=[self.pdfium.raw.FPDF_PAGEOBJ_IMAGE], max_depth=4):
            left, bottom, right, top = obj.get_bounds()
            if (right - left) * (top - bottom) > 0.5 * w * h:
                return True
        return False

    def page(self, number: int, unless_text: bool) -> dict[str, Any]:
        import numpy as np

        page = self.pdf[number - 1]
        if unless_text and not self._mostly_picture(page):
            return {"text": "", "lines": []}
        scale = min(DPI / 72, MAX_SIDE / max(*page.get_size(), 1))
        image = page.render(scale=scale, grayscale=True).to_numpy()
        image = image.reshape(image.shape[0], image.shape[1])
        if int(image.max()) - int(image.min()) < 24:
            return {"text": "", "lines": []}  # a blank page
        turns = 0
        sure, lines = self._look(image)
        if sure and sure < 0.85:  # on its side or upside down?
            for k in (1, 3, 2):
                other = self._look(np.ascontiguousarray(np.rot90(image, k)))
                if other[0] > sure + 0.05:
                    turns, sure, lines = k, *other
        h, w = image.shape if turns % 2 == 0 else image.shape[::-1]
        boxes: list[Box] = []
        for corners, text in lines[:MAX_LINES]:
            xs, ys = [float(p[0]) / w for p in corners], [float(p[1]) / h for p in corners]
            boxes.append((min(xs), min(ys), max(xs), max(ys), text.replace("\0", "")[:1000]))
        ordered, whole = in_reading_order(boxes)
        out = []
        for left, top, right, bottom, text in ordered:
            (x1, y1), (x2, y2) = _turn_back(left, top, turns), _turn_back(right, bottom, turns)
            x, y = max(0.0, min(x1, x2)), max(0.0, min(y1, y2))
            width, height = min(1.0, max(x1, x2)) - x, min(1.0, max(y1, y2)) - y
            out.append([text, round(x, 4), round(y, 4), round(max(0.0, width), 4), round(max(0.0, height), 4)])
        return {"text": whole, "lines": out}


def main() -> None:
    try:  # if memory runs out, this process goes before the edge does
        Path("/proc/self/oom_score_adj").write_text("1000")
    except OSError:
        pass
    # Only answers go to the parent, whatever a library prints.
    answers = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    reader = None
    for line in sys.stdin:
        ask = json.loads(line)
        try:
            reader = reader or _Reader(sys.argv[1])
            got = reader.page(int(ask["page"]), bool(ask["unless_text"]))
        except Exception as exc:  # noqa: BLE001
            got = {"error": type(exc).__name__}
        answers.write(json.dumps(got) + "\n")
        answers.flush()


if __name__ == "__main__":
    main()
