const CSP_STATIC =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

const SAFE_HTML_TAGS = new Set([
  "a",
  "abbr",
  "article",
  "aside",
  "b",
  "bdi",
  "bdo",
  "blockquote",
  "br",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "data",
  "dd",
  "del",
  "details",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "main",
  "mark",
  "nav",
  "ol",
  "p",
  "pre",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "section",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "u",
  "ul",
  "var",
  "wbr",
]);

const SAFE_SVG_TAGS = new Set([
  "svg",
  "g",
  "defs",
  "title",
  "desc",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "pattern",
  "marker",
  "symbol",
  "use",
  "image",
]);

const SAFE_HTML_ATTRS = new Set([
  "align",
  "alt",
  "aria-label",
  "aria-labelledby",
  "aria-hidden",
  "border",
  "cellpadding",
  "cellspacing",
  "class",
  "colspan",
  "datetime",
  "dir",
  "height",
  "href",
  "id",
  "lang",
  "open",
  "role",
  "rowspan",
  "scope",
  "src",
  "start",
  "style",
  "summary",
  "title",
  "valign",
  "width",
]);

const SAFE_SVG_ATTRS = new Set([
  "alignment-baseline",
  "aria-label",
  "class",
  "clip-path",
  "clip-rule",
  "color",
  "cx",
  "cy",
  "d",
  "dominant-baseline",
  "dx",
  "dy",
  "fill",
  "fill-opacity",
  "fill-rule",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "fx",
  "fy",
  "gradienttransform",
  "gradientunits",
  "height",
  "href",
  "id",
  "letter-spacing",
  "marker-end",
  "marker-mid",
  "marker-start",
  "markerheight",
  "markerunits",
  "markerwidth",
  "mask",
  "offset",
  "opacity",
  "orient",
  "overflow",
  "patternunits",
  "points",
  "preserveaspectratio",
  "r",
  "refx",
  "refy",
  "role",
  "rx",
  "ry",
  "spreadmethod",
  "stop-color",
  "stop-opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "style",
  "text-anchor",
  "text-decoration",
  "transform",
  "viewbox",
  "width",
  "x",
  "x1",
  "x2",
  "xlink:href",
  "xmlns",
  "xmlns:xlink",
  "y",
  "y1",
  "y2",
]);

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function scrubCss(css: string): string {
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

function sanitizeNode(node: Node, outDoc: Document, inSvg: boolean, styles: string[]): Node | null {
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

export type SandboxedReviewBridge = {
  nonce: string;
  token: string;
};

function reviewBridgeScript(nonce: string, token: string): string {
  const safeToken = JSON.stringify(token);
  return `<script nonce="${nonce}">(function(){
var T=${safeToken},CH="conclave-review",PATH_RE=/^\\d{1,5}(?:\\.\\d{1,5}){0,63}$/,CMT_RE=/^cmt_[a-z0-9]+$/;
var root=document.getElementById("__conclave_root");
if(!root)return;
function pathOf(el){
  var parts=[],cur=el;
  while(cur&&cur!==root&&cur.parentElement){
    var idx=0,sib=cur.previousElementSibling;
    while(sib){idx++;sib=sib.previousElementSibling;}
    parts.unshift(String(idx));
    cur=cur.parentElement;
  }
  return cur===root&&parts.length?parts.join("."):"";
}
function byPath(path){
  if(!PATH_RE.test(path))return null;
  var cur=root,parts=path.split(".");
  for(var i=0;i<parts.length;i++){
    var n=Number(parts[i]);
    if(!cur||!cur.children||n<0||n>=cur.children.length)return null;
    cur=cur.children[n];
  }
  return cur;
}
root.addEventListener("click",function(ev){
  var el=ev.target&&ev.target.nodeType===1?ev.target:ev.target&&ev.target.parentElement;
  if(!el||!root.contains(el))return;
  if(el.tagName==="A")ev.preventDefault();
  var marked=el.closest&&el.closest("[data-conclave-cmt]");
  var sel=window.getSelection?String(window.getSelection()).trim():"";
  if(marked&&!sel){
    var cid=marked.getAttribute("data-conclave-cmt")||"";
    if(CMT_RE.test(cid)){
      window.parent.postMessage({channel:CH,token:T,type:"open_comment",commentId:cid},"*");
      return;
    }
  }
  var path=pathOf(el);
  if(!path||!PATH_RE.test(path))return;
  var quote=(sel||el.textContent||"").replace(/\\s+/g," ").trim().slice(0,300);
  window.parent.postMessage({channel:CH,token:T,type:"select",path:path,quote:quote},"*");
},true);
window.addEventListener("message",function(ev){
  if(ev.source!==window.parent)return;
  var d=ev.data;
  if(!d||typeof d!=="object"||d.channel!==CH||d.token!==T)return;
  if(d.type==="marks"&&Array.isArray(d.items)){
    var old=root.querySelectorAll("[data-conclave-cmt]");
    for(var i=0;i<old.length;i++){old[i].removeAttribute("data-conclave-cmt");old[i].classList.remove("__conclave_marked");}
    for(var j=0;j<d.items.length&&j<200;j++){
      var it=d.items[j];
      if(!it||typeof it.path!=="string"||typeof it.commentId!=="string"||!CMT_RE.test(it.commentId))continue;
      var node=byPath(it.path);
      if(node){node.setAttribute("data-conclave-cmt",it.commentId);node.classList.add("__conclave_marked");}
    }
  }else if(d.type==="focus"&&typeof d.path==="string"){
    var prev=root.querySelectorAll(".__conclave_focused");
    for(var k=0;k<prev.length;k++)prev[k].classList.remove("__conclave_focused");
    var target=byPath(d.path);
    if(target){target.classList.add("__conclave_focused");target.scrollIntoView({behavior:"smooth",block:"center"});}
  }
});
})();</script>`;
}

export function buildSandboxedSrcDoc(
  raw: string,
  mode: "html" | "svg",
  bridge?: SandboxedReviewBridge,
): string {
  const parser = new DOMParser();
  const styles: string[] = [];
  const outDoc = document.implementation.createHTMLDocument("");
  const container = outDoc.createElement("div");
  const csp = bridge
    ? `default-src 'none'; script-src 'nonce-${bridge.nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`
    : CSP_STATIC;
  const markCss = bridge
    ? `.__conclave_marked{outline:2px solid #2563eb;background:rgba(250,204,21,0.22);border-radius:3px;cursor:pointer}.__conclave_focused{outline:2px solid #2563eb;outline-offset:2px;background:rgba(37,99,235,0.14)}`
    : "";
  const scriptTag = bridge ? reviewBridgeScript(bridge.nonce, bridge.token) : "";

  if (mode === "svg") {
    let parsed = parser.parseFromString(raw || "", "image/svg+xml");
    if (parsed.querySelector("parsererror")) {
      parsed = parser.parseFromString(raw || "", "text/html");
    }
    const svgRoot = parsed.querySelector("svg");
    if (svgRoot) {
      const clean = sanitizeNode(svgRoot, outDoc, true, styles);
      if (clean) container.appendChild(clean);
    }
    const css = styles.join("\n");
    return (
      `<!doctype html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
      `<style>html,body{margin:0;padding:12px;background:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;box-sizing:border-box}svg{max-width:100%;height:auto}${markCss}${css}</style>` +
      `</head><body><div id="__conclave_root">${container.innerHTML}</div>${scriptTag}</body></html>`
    );
  }

  const parsed = parser.parseFromString(raw || "", "text/html");
  for (const st of Array.from(parsed.head.querySelectorAll("style"))) {
    const cleaned = scrubCss(st.textContent ?? "");
    if (cleaned.trim()) styles.push(cleaned);
  }
  for (const ch of Array.from(parsed.body.childNodes)) {
    const cleanCh = sanitizeNode(ch, outDoc, false, styles);
    if (cleanCh) container.appendChild(cleanCh);
  }
  const css = styles.join("\n");
  return (
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style>body{font-family:system-ui,-apple-system,sans-serif;margin:16px;color:#18181b;background:#fff;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #e4e4e7;padding:6px 10px;text-align:left}th{background:#f4f4f5}${markCss}${css}</style>` +
    `</head><body><div id="__conclave_root">${container.innerHTML}</div>${scriptTag}</body></html>`
  );
}
