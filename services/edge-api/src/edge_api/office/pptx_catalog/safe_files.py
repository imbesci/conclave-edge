from __future__ import annotations

from pathlib import Path

from edge_api.office.pptx_catalog.limits import MAX_ICON_MEDIA_BYTES, MAX_LOGO_PIXELS

_SFNT_MAGICS = (b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf")


def validate_logo_head(head: bytes) -> None:
    if not head or len(head) < 8:
        raise ValueError("logo must be a valid PNG or JPEG image")
    if head.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")):
        return
    raise ValueError("logo must be a valid PNG or JPEG image")


def validate_logo_path(path: Path) -> None:
    """Validate an uploaded corporate logo file with Pillow (format, decode, and <= 25 MP cap, H4)."""
    from PIL import Image, UnidentifiedImageError

    raw_size = path.stat().st_size
    if raw_size <= 0 or raw_size > MAX_ICON_MEDIA_BYTES:
        raise ValueError(f"logo must be non-empty and at most {MAX_ICON_MEDIA_BYTES // 1_000_000} MB")
    prev_max = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = MAX_LOGO_PIXELS
    try:
        with Image.open(path) as img:
            fmt = (img.format or "").upper()
            if fmt not in ("PNG", "JPEG", "MPO"):
                raise ValueError("logo must be a valid PNG or JPEG image")
            w, h = img.size
            if w <= 0 or h <= 0 or w * h > MAX_LOGO_PIXELS:
                raise ValueError(f"logo dimensions exceed maximum pixel limit ({MAX_LOGO_PIXELS} pixels)")
            img.verify()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise ValueError(
            "logo must be a valid, uncorrupted PNG or JPEG image within safe dimensions"
        ) from exc
    finally:
        Image.MAX_IMAGE_PIXELS = prev_max


def validate_font_head(head: bytes) -> None:
    if not head or len(head) < 12 or head[:4] not in _SFNT_MAGICS:
        raise ValueError("font must be a valid TrueType (.ttf) or OpenType (.otf) font file")
