from __future__ import annotations

import math
from typing import Any

MAX_POINTER_COORD = 1_000_000.0
MAX_SELECTED_ELEMENTS = 100
MAX_ELEMENT_ID_CHARS = 80


def valid_pointer(raw: Any) -> dict[str, Any] | None:
    """Strictly validate cursor pointer coordinates as finite bounded floats before forwarding to core (C3)."""
    if not isinstance(raw, dict):
        return None
    rx, ry = raw.get("x"), raw.get("y")
    if isinstance(rx, bool) or isinstance(ry, bool) or rx is None or ry is None:
        return None
    try:
        fx, fy = float(rx), float(ry)
    except (TypeError, ValueError, OverflowError):
        return None
    if (
        not (math.isfinite(fx) and math.isfinite(fy))
        or abs(fx) > MAX_POINTER_COORD
        or abs(fy) > MAX_POINTER_COORD
    ):
        return None
    return {
        "x": round(fx, 2),
        "y": round(fy, 2),
        "tool": "laser" if raw.get("tool") == "laser" else "pointer",
    }


def cursor_operation(frame: dict[str, Any]) -> dict[str, Any] | None:
    """What core is told about a moved cursor, or None when the pointer in it makes no sense."""
    operation: dict[str, Any] = {"op": "cursor"}
    if "pointer" in frame:
        pointer = valid_pointer(frame["pointer"])
        if pointer is None:
            return None
        operation["pointer"] = pointer
    if frame.get("button") in ("up", "down"):
        operation["button"] = frame["button"]
    selected = frame.get("selectedElementIds")
    if isinstance(selected, dict):
        first = list(selected.items())[:MAX_SELECTED_ELEMENTS]
        operation["selectedElementIds"] = {str(k)[:MAX_ELEMENT_ID_CHARS]: True for k, v in first if v}
    return operation
