import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { DomSanitizer, type SafeHtml } from "@angular/platform-browser";

import { IconComponent } from "./ui";

const CSP_STATIC =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

const SAFE_HTML_TAGS = new Set([
  "a", "abbr", "article", "aside", "b", "bdi", "bdo", "blockquote", "br", "caption", "cite",
  "code", "col", "colgroup", "data", "dd", "del", "details", "dfn", "div", "dl", "dt", "em",
  "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i",
  "img", "ins", "kbd", "li", "main", "mark", "nav", "ol", "p", "pre", "q", "rp", "rt", "ruby",
  "s", "samp", "section", "small", "span", "strong", "sub", "summary", "sup", "table", "tbody",
  "td", "tfoot", "th", "thead", "time", "tr", "u", "ul", "var", "wbr",
]);

const SAFE_SVG_TAGS = new Set([
  "svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse", "line", "polyline",
  "polygon", "text", "tspan", "lineargradient", "radialgradient", "stop", "clippath", "mask",
  "pattern", "marker", "symbol", "use", "image",
]);

const SAFE_HTML_ATTRS = new Set([
  "align", "alt", "aria-label", "aria-labelledby", "aria-hidden", "border", "cellpadding",
  "cellspacing", "class", "colspan", "datetime", "dir", "height", "href", "id", "lang", "open",
  "role", "rowspan", "scope", "src", "start", "style", "summary", "title", "valign", "width",
]);

const SAFE_SVG_ATTRS = new Set([
  "alignment-baseline", "aria-label", "class", "clip-path", "clip-rule", "color", "cx", "cy",
  "d", "dominant-baseline", "dx", "dy", "fill", "fill-opacity", "fill-rule", "font-family",
  "font-size", "font-style", "font-weight", "fx", "fy", "gradienttransform", "gradientunits",
  "height", "href", "id", "letter-spacing", "marker-end", "marker-mid", "marker-start",
  "markerheight", "markerunits", "markerwidth", "mask", "offset", "opacity", "orient",
  "overflow", "patternunits", "points", "preserveaspectratio", "r", "refx", "refy", "role",
  "rx", "ry", "spreadmethod", "stop-color", "stop-opacity", "stroke", "stroke-dasharray",
  "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
  "stroke-opacity", "stroke-width", "style", "text-anchor", "text-decoration", "transform",
  "viewbox", "width", "x", "x1", "x2", "xlink:href", "xmlns", "xmlns:xlink", "y", "y1", "y2",
]);

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function scrubCss(css: string): string {
  // Strip CSS comments, @import/@charset, neutralize external url(...), and escape ALL '<' so
  // synthesized tags like `<@import x;/style><link ...>` or SVG CDATA can NEVER break out of <style> (HIGH-1).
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
  // Never allow external http(s)://, //, javascript:, vbscript:, or data:text/html links inside static preview.
  return false;
}

function sanitizeNode(node: Node, outDoc: Document, inSvg: boolean, styles: string[]): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent ?? "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  const el = node as Element;
  const tag = el.localName.toLowerCase();

  // Explicitly drop <script>, <link> (preconnect/dns-prefetch!), <meta>, <base>, <iframe>, <object>, <embed>, <form>, <foreignObject>, etc.
  if (tag === "style") {
    const cleaned = scrubCss(el.textContent ?? "");
    if (cleaned.trim()) styles.push(cleaned);
    return null;
  }
  const enteringSvg = tag === "svg";
  const isSvg = inSvg || enteringSvg;
  if (isSvg && !SAFE_SVG_TAGS.has(tag)) {
    return null;
  }
  if (!isSvg && !SAFE_HTML_TAGS.has(tag)) {
    // Unwrap harmless document wrappers like <html>/<body>/<head>; drop everything else.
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

export function buildSandboxedSrcDoc(raw: string, mode: "html" | "svg"): string {
  // H1 & H2: Parse untrusted markup in an inert DOMParser document (never triggers network fetches,
  // <link rel=preconnect/dns-prefetch>, or scripts), rebuild strictly via allowlist, and render inside
  // `<iframe sandbox="">` with ZERO scripts (eliminating WebRTC TURN/STUN and all DOM exfiltration).
  const parser = new DOMParser();
  const styles: string[] = [];
  const outDoc = document.implementation.createHTMLDocument("");
  const container = outDoc.createElement("div");

  if (mode === "svg") {
    let parsed = parser.parseFromString(raw || "", "image/svg+xml");
    if (parsed.querySelector("parsererror")) {
      parsed = parser.parseFromString(raw || "", "text/html");
    }
    const svgRoot = parsed.querySelector("svg");
    if (svgRoot) {
      // Collect any safe <style> inside SVG while sanitizing elements.
      const clean = sanitizeNode(svgRoot, outDoc, true, styles);
      if (clean) container.appendChild(clean);
    }
    const css = styles.join("\n");
    return (
      `<!doctype html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${CSP_STATIC}">` +
      `<style>html,body{margin:0;padding:12px;background:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;box-sizing:border-box}svg{max-width:100%;height:auto}${css}</style>` +
      `</head><body>${container.innerHTML}</body></html>`
    );
  }

  const parsed = parser.parseFromString(raw || "", "text/html");
  // Extract only scrubbed <style> blocks from <head> (never <link>, <meta>, <base>, <script>).
  for (const st of Array.from(parsed.head.querySelectorAll("style"))) {
    const cleaned = scrubCss(st.textContent ?? "");
    if (cleaned.trim()) styles.push(cleaned);
  }
  for (const ch of Array.from(parsed.body.childNodes)) {
    const clean = sanitizeNode(ch, outDoc, false, styles);
    if (clean) container.appendChild(clean);
  }
  const css = styles.join("\n");
  return (
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${CSP_STATIC}">` +
    `<style>body{font-family:system-ui,-apple-system,sans-serif;margin:16px;color:#18181b;background:#fff;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #e4e4e7;padding:6px 10px;text-align:left}th{background:#f4f4f5}${css}</style>` +
    `</head><body>${container.innerHTML}</body></html>`
  );
}

@Component({
  selector: "conclave-sandbox-frame",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <div class="sandbox-frame-wrap">
      <div class="sandbox-bar">
        <span class="lbl" style="display: inline-flex; align-items: center; gap: 6px">
          <conclave-icon name="shield" color="var(--ok)" [size]="13" />
          Isolated sandbox · scripts disabled · zero network
        </span>
        <div style="display: flex; gap: 6px; align-items: center">
          <button class="btn small" type="button" (click)="view.set(view() === 'preview' ? 'source' : 'preview')">
            <conclave-icon name="code" [size]="13" />{{ view() === "preview" ? "Source" : "Preview" }}
          </button>
          <button class="btn small" type="button" (click)="copy()">{{ copied() ? "Copied ✓" : "Copy" }}</button>
        </div>
      </div>

      @if (view() === "source") {
        <pre class="sandbox-source"><code>{{ content() }}</code></pre>
      } @else {
        <!-- H1 & H2: Static sandbox="" (zero scripts, zero WebRTC, zero same-origin, zero navigation) + allowlist-sanitized srcdoc! -->
        <iframe class="sandbox-iframe"
          sandbox=""
          referrerpolicy="no-referrer"
          [attr.title]="title() || (mode() === 'svg' ? 'Sandboxed SVG preview' : 'Sandboxed HTML preview')"
          [srcdoc]="trustedSrcDoc()"></iframe>
      }
    </div>
  `,
})
export class SandboxedArtifactFrameComponent {
  readonly content = input.required<string>();
  readonly mode = input<"html" | "svg">("html");
  readonly title = input<string | undefined>(undefined);

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly view = signal<"preview" | "source">("preview");
  protected readonly copied = signal(false);

  protected readonly trustedSrcDoc = computed<SafeHtml>(() =>
    // Safe: output is strictly allowlist-sanitized HTML/SVG rendered inside a scriptless opaque-origin <iframe sandbox="">.
    this.sanitizer.bypassSecurityTrustHtml(
      buildSandboxedSrcDoc(this.content(), this.mode()),
    ),
  );

  protected copy() {
    void navigator.clipboard?.writeText(this.content()).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    });
  }
}
