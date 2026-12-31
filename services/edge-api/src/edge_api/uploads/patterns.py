from __future__ import annotations

import codecs
import re

_CELL_COL_RE = re.compile(r"^([A-Za-z]+)")


_MSIP_PROP_RE = re.compile(r"^MSIP_Label_([0-9a-fA-F-]+)_(Enabled|Name)$", re.IGNORECASE)


MAX_PDF_XMP_BYTES = 1_048_576


UNREADABLE_MIP_SENTINEL = "__conclave_unreadable_sensitivity_label__"


_EMPTY_ATTRS: dict[str, str] = {}


_ASCII = bytes(range(128))


_UTF16_MARKS = (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)
