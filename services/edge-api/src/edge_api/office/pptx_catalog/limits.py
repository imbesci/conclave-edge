"""Safe, bounded OOXML PowerPoint (.pptx / .potx) catalog and accessible corporate icon indexer.

Runs inside `document_worker` (env-stripped, non-dumpable, resource-capped child process) whenever an admin or space
member uploads a corporate slide pack. Extracts:
- Slide dimensions & aspect ratio
- Corporate theme color scheme (`clrScheme`) and heading/body fonts (`fontScheme`)
- Slide Masters & named Slide Layouts (roles, placeholders)
- Sample slides (marking Icon Library / Icon Sheet slides)
- Accessibility-labeled corporate icons (`cNvPr/@descr`, `@title`, meaningful `@name`, and paired icon-sheet
  captions across `<p:sp>`, `<p:grpSp>`, and `<p:pic>` including `<asvg:svgBlip>`)

Mirrors `sandbox_mcp.pptx_templates` bounds and icon-harvesting rules so edge-indexed catalogs and sandbox
runtime cloning agree cleanly.
"""

from __future__ import annotations

import re

from lxml import etree as LET

_NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships"


_NS_OREL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


_NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"


_NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"


_NS_ASVG = "http://schemas.microsoft.com/office/drawing/2016/SVG/main"


_REL_SLIDE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"


_REL_SLIDE_LAYOUT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout"


_REL_SLIDE_MASTER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster"


_REL_THEME = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme"


_XML_PARSER = LET.XMLParser(resolve_entities=False, no_network=True, huge_tree=False, recover=False)


MAX_TEMPLATE_BYTES = 9_500_000


MAX_ICON_MEDIA_BYTES = 5_000_000


MAX_LOGO_PIXELS = 25_000_000


MAX_ARCHIVE_ENTRIES = 5_000


MAX_ARCHIVE_ENTRY_BYTES = 10_000_000


MAX_ARCHIVE_TOTAL_BYTES = 50_000_000


MAX_ARCHIVE_RATIO = 100


_ICON_MIN_EMU = 137_160


_ICON_MAX_EMU = 2_286_000


_MAX_HARVESTED_ICONS = 200


_SAFE_ICON_MEDIA_EXTS = frozenset({".svg", ".png", ".jpg", ".jpeg", ".gif"})


_DISALLOWED_ICON_LOCAL_TAGS = frozenset(
    {
        "AlternateContent",
        "graphicFrame",
        "oleObj",
        "chart",
        "videoFile",
        "audioFile",
        "wavAudioFile",
        "quickTimeFile",
        "control",
        "contentPart",
    }
)


_ICON_SHEET_KEYWORDS = (
    "icon",
    "icons",
    "pictogram",
    "pictograms",
    "symbol",
    "symbols",
    "glyph",
    "glyphs",
    "visual library",
    "asset library",
    "brand assets",
    "graphics library",
)


_GENERIC_SHAPE_NAME_RE = re.compile(
    r"^(?:picture|image|graphic|group|shape|rectangle|oval|ellipse|line|connector|freeform|"
    r"text ?box|title|subtitle|content|placeholder|slide number|footer|date|object|chart|table|"
    r"diagram|straight connector|rounded rectangle|right arrow|left arrow|up arrow|down arrow|"
    r"callout|frame|graphicframe|isosceles triangle|isoceles triangle|parallelogram|chevron|"
    r"google shape|slide)\s*[\d#:_-]*$",
    re.IGNORECASE,
)


_TRIVIAL_PRST_GEOMS = frozenset({"rect", "roundRect", "line", "straightConnector1", "accentBorderCallout1"})


_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


_WS_RE = re.compile(r"[\r\n\t]+")


_HEX6_RE = re.compile(r"^[0-9A-Fa-f]{6}$")


_STOPWORDS = frozenset(
    {
        "icon",
        "icons",
        "pictogram",
        "symbol",
        "shape",
        "graphic",
        "image",
        "picture",
        "the",
        "a",
        "an",
        "of",
        "for",
        "with",
        "and",
        "or",
        "in",
        "on",
        "to",
    }
)
