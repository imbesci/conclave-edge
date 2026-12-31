import {
  SAFE_DATA_IMAGE_RE,
  SAFE_SVG_TAGS,
  SAFE_HTML_TAGS,
  SAFE_SVG_ATTRS,
  SAFE_HTML_ATTRS,
} from "@/lib/pages/sandbox/allowed-html";

export function scrubCss(css: string): string {
  return (css || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@(?:import|charset)\b[^;{}]*(?:;|$)/gi, "")
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, inner: string) => {
      const target = (inner || "").trim();
      if (target.startsWith("#") || SAFE_DATA_IMAGE_RE.test(target)) {
        return `url("${target}")`;
      }
      return "none";
    })
    .replace(/expression\s*\(/gi, "invalid(")
    .replace(/</g, "\\3c ");
}
function isSafeUrl(attr: string, val: string, isSvg: boolean): boolean {
  const v = (val || "").trim();
  if (!v) return false;
  if (v.startsWith("#")) return true;
  if (attr === "src" || (isSvg && (attr === "href" || attr === "xlink:href"))) {
    return SAFE_DATA_IMAGE_RE.test(v);
  }
  return false;
}

export function sanitizeNode(node: Node, outDoc: Document, inSvg: boolean, styles: string[]): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent ?? "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  const el = node as Element;
  const tag = el.localName.toLowerCase();

  if (tag === "style") {
    const cleaned = scrubCss(el.textContent ?? "");
    if (cleaned.trim()) styles.push(cleaned);
    return null;
  }
  const enteringSvg = tag === "svg";
  const isSvg = inSvg || enteringSvg;
  if (isSvg && !SAFE_SVG_TAGS.has(tag)) return null;
  if (!isSvg && !SAFE_HTML_TAGS.has(tag)) {
    if (tag === "html" || tag === "body") {
      const frag = outDoc.createDocumentFragment();
      for (const ch of Array.from(el.childNodes)) {
        const cleanCh = sanitizeNode(ch, outDoc, false, styles);
        if (cleanCh) frag.appendChild(cleanCh);
      }
      return frag;
    }
    return null;
  }

  const clone = isSvg
    ? outDoc.createElementNS("http://www.w3.org/2000/svg", el.localName)
    : outDoc.createElement(tag);

  const allowedAttrs = isSvg ? SAFE_SVG_ATTRS : SAFE_HTML_ATTRS;
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on") || !allowedAttrs.has(name)) continue;
    const val = attr.value;
    if (name === "style") {
      const cleanStyle = scrubCss(val);
      if (cleanStyle.trim()) clone.setAttribute("style", cleanStyle);
      continue;
    }
    if (name === "href" || name === "xlink:href" || name === "src") {
      if (!isSafeUrl(name, val, isSvg)) continue;
      if (tag === "use" && !val.trim().startsWith("#")) continue;
    }
    clone.setAttribute(attr.name, val);
  }

  for (const ch of Array.from(el.childNodes)) {
    const cleanCh = sanitizeNode(ch, outDoc, isSvg, styles);
    if (cleanCh) clone.appendChild(cleanCh);
  }
  return clone;
}
