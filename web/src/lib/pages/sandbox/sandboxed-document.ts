import { type SandboxedReviewBridge, reviewBridgeScript } from "./review-bridge";
import { sanitizeNode, scrubCss } from "./sanitize-node";

export const CSP_STATIC =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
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
