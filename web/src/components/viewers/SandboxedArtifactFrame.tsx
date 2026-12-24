import { Code2, MessageSquarePlus, Shield } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import type { ElementAnchor, ReviewAnchor } from "@/lib/review";
import { buildSandboxedSrcDoc } from "@/lib/sandbox-html";

const PATH_RE = /^\d{1,5}(?:\.\d{1,5}){0,63}$/;
const CMT_RE = /^cmt_[a-z0-9]+$/;

function randomToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function SandboxedArtifactFrame({
  content,
  mode = "html",
  title,
  comments,
  focusAnchor,
  onRequestComment,
  onClickCommentMark,
}: {
  content: string;
  mode?: "html" | "svg";
  title?: string;
  comments?: ArtifactComment[];
  focusAnchor?: ReviewAnchor | null;
  onRequestComment?: (anchor: ElementAnchor) => void;
  onClickCommentMark?: (commentId: string) => void;
}) {
  const interactive = Boolean(onRequestComment);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<"preview" | "source">("preview");
  const [copied, setCopied] = useState(false);
  const [picked, setPicked] = useState<ElementAnchor | null>(null);
  const [loads, setLoads] = useState(0); // the frame starts afresh on every load, and needs its marks again

  const bridge = useMemo(
    () => (interactive ? { nonce: randomToken(), token: randomToken() } : undefined),
    // New nonce+token whenever content or interactive mode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, mode, interactive],
  );

  const srcDoc = useMemo(() => buildSandboxedSrcDoc(content, mode, bridge), [content, mode, bridge]);

  const elementMarks = useMemo(
    () =>
      (comments ?? [])
        .filter((c) => c.status === "open" && !c.deleted_at && c.anchor?.kind === "element" && PATH_RE.test(String(c.anchor.path || "")))
        .map((c) => ({ path: String(c.anchor.path), commentId: c.comment_id })),
    [comments],
  );

  // Listen for validated postMessage frames from our sandboxed iframe only
  useEffect(() => {
    if (!bridge) return;
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const d = ev.data;
      if (!d || typeof d !== "object" || d.channel !== "conclave-review" || d.token !== bridge.token) {
        return;
      }
      if (d.type === "select" && typeof d.path === "string" && PATH_RE.test(d.path)) {
        const quote = typeof d.quote === "string" ? d.quote.slice(0, 300).trim() : "";
        setPicked({ kind: "element", path: d.path, ...(quote ? { quote } : {}) });
      } else if (d.type === "open_comment" && typeof d.commentId === "string" && CMT_RE.test(d.commentId)) {
        onClickCommentMark?.(d.commentId);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [bridge, onClickCommentMark]);

  // Sync comment marks into the iframe
  useEffect(() => {
    if (!bridge || !loads || view !== "preview") return;
    iframeRef.current?.contentWindow?.postMessage(
      { channel: "conclave-review", token: bridge.token, type: "marks", items: elementMarks },
      "*",
    );
  }, [bridge, loads, view, elementMarks]);

  // Focus/scroll to an element when a comment is clicked
  useEffect(() => {
    if (!bridge || !loads || view !== "preview") return;
    if (focusAnchor?.kind === "element" && typeof focusAnchor.path === "string" && PATH_RE.test(focusAnchor.path)) {
      iframeRef.current?.contentWindow?.postMessage(
        { channel: "conclave-review", token: bridge.token, type: "focus", path: focusAnchor.path },
        "*",
      );
    }
  }, [bridge, loads, view, focusAnchor]);

  const copy = () => {
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="sandbox-frame-wrap">
      <div className="sandbox-bar">
        <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Shield size={13} color="var(--ok)" />
          {interactive
            ? "Isolated sandbox · click any element to comment · zero network"
            : "Isolated sandbox · scripts disabled · zero network"}
        </span>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button
            className="btn small"
            type="button"
            onClick={() => setView((v) => (v === "preview" ? "source" : "preview"))}
          >
            <Code2 size={13} />
            {view === "preview" ? "Source" : "Preview"}
          </button>
          <button className="btn small" type="button" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      {interactive && picked && view === "preview" && (
        <div className="review-select-bar">
          <span className="review-anchor-pill" title={picked.quote || `Element ${picked.path}`}>
            {picked.quote ? `“${picked.quote.slice(0, 70)}”` : `Element ${picked.path}`}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn primary small"
              onClick={() => {
                onRequestComment?.(picked);
                setPicked(null);
              }}
            >
              <MessageSquarePlus size={12} />
              Comment
            </button>
            <button type="button" className="btn small" onClick={() => setPicked(null)}>
              Clear
            </button>
          </div>
        </div>
      )}

      {view === "source" ? (
        <pre className="sandbox-source">
          <code>{content}</code>
        </pre>
      ) : (
        <iframe
          ref={iframeRef}
          className="sandbox-iframe"
          sandbox={interactive ? "allow-scripts" : ""}
          referrerPolicy="no-referrer"
          title={title || (mode === "svg" ? "Sandboxed SVG preview" : "Sandboxed HTML preview")}
          srcDoc={srcDoc}
          onLoad={() => setLoads((n) => n + 1)}
        />
      )}
    </div>
  );
}
