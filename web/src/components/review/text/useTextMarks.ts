import type { ArtifactComment } from "@/lib/api";
import { findQuote } from "@/lib/citations/quote";
import type { ReviewAnchor, CellAnchor, TextAnchor } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useRef, useEffect, useMemo } from "react";

type UseTextMarksOptions = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onQuoteMissing: (() => void) | undefined;
  openComments: ArtifactComment[];
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
};

export function useTextMarks({
  mode,
  content,
  selectedCommentId,
  focusAnchor,
  highlight,
  onQuoteMissing,
  openComments,
  setSelectionAnchor,
}: UseTextMarksOptions) {
  const missingRef = useRef(onQuoteMissing);
  missingRef.current = onQuoteMissing;
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!containerRef.current) return;
    if (focusAnchor) {
      if (selectedCommentId) {
        const el = containerRef.current.querySelector(`[data-review-cmt="${selectedCommentId}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
      }
      if (focusAnchor.kind === "cell" && focusAnchor.range) {
        const cellRef = String(focusAnchor.range).split(":")[0]!.replace(/\$/g, "").toUpperCase();
        const td = containerRef.current.querySelector(`[data-csv-cell="${cellRef}"]`);
        td?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    if (highlight && mode !== "csv") {
      const el = containerRef.current.querySelector('[data-cite-hit="true"]');
      if (el) el.scrollIntoView({ block: "center" });
      else if (content) missingRef.current?.();
    }
  }, [focusAnchor, selectedCommentId, highlight, mode, content]);
  const handleTextSelection = () => {
    if (mode === "csv") return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (text.length < 2 || !containerRef.current) return;
    if (!containerRef.current.contains(sel.anchorNode)) return;
    const quote = text.slice(0, 900);
    const hit = findQuote(content, quote);
    setSelectionAnchor({
      kind: "text",
      quote,
      ...(hit ? { start: hit[0], end: hit[1] } : {}),
    });
  };
  const prettyJson = useMemo(() => {
    if (mode !== "json" || !content) return content;
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }, [mode, content]);
  const markedPlainSegments = useMemo(() => {
    if (mode !== "text" && mode !== "json") return null;
    const src = mode === "json" ? prettyJson : content;
    const spans: { start: number; end: number; comment?: ArtifactComment; cited?: boolean }[] = [];
    for (const c of openComments) {
      const quote = typeof c.anchor?.quote === "string" ? c.anchor.quote.trim() : "";
      if (!quote) continue;
      const hit = findQuote(src, quote);
      if (hit && !spans.some((s) => hit[0] < s.end && s.start < hit[1])) {
        spans.push({ start: hit[0], end: hit[1], comment: c });
      }
    }
    const cited = highlight?.trim();
    if (cited) {
      const hit = findQuote(src, cited);
      if (hit && !spans.some((s) => hit[0] < s.end && s.start < hit[1])) {
        spans.push({ start: hit[0], end: hit[1], cited: true });
      }
    }
    spans.sort((a, b) => a.start - b.start);
    const out: (
      | { kind: "plain"; text: string }
      | { kind: "mark"; text: string; comment?: ArtifactComment; cited?: boolean }
    )[] = [];
    let pos = 0;
    for (const sp of spans) {
      if (sp.start > pos) out.push({ kind: "plain", text: src.slice(pos, sp.start) });
      out.push({ kind: "mark", text: src.slice(sp.start, sp.end), comment: sp.comment, cited: sp.cited });
      pos = sp.end;
    }
    if (pos < src.length) out.push({ kind: "plain", text: src.slice(pos) });
    return out;
  }, [mode, content, prettyJson, openComments, highlight]);
  return { containerRef, handleTextSelection, markedPlainSegments };
}
