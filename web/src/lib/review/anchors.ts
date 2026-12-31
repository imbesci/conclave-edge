import type { ArtifactComment, ChartSpec } from "@/lib/api";
import { findQuote } from "@/lib/citations/quote";
import type { DocumentBlock } from "@/lib/review/review-types";

export function formatAnchorLabel(anchor?: Record<string, any> | null): string {
  if (!anchor) return "";
  switch (anchor.kind) {
    case "cell":
      return anchor.sheet ? `${anchor.sheet}!${anchor.range}` : String(anchor.range || "");
    case "page":
      return anchor.w ? `Page ${anchor.page} (region)` : `Page ${anchor.page}`;
    case "slide":
      return anchor.shape ? `Slide ${anchor.slide} · ${anchor.shape}` : `Slide ${anchor.slide}`;
    case "chart":
      return [anchor.series, anchor.point]
        .filter((v) => v !== undefined && v !== null && v !== "")
        .join(", ");
    case "paragraph": {
      const ref = String(anchor.ref || "");
      const t = /^t(\d+)r(\d+)c(\d+)p(\d+)$/.exec(ref);
      if (t) return `Table · Row ${Number(t[2]) + 1}, Col ${Number(t[3]) + 1}`;
      const p = /^p(\d+)$/.exec(ref);
      return p ? `Paragraph ${Number(p[1]) + 1}` : "Paragraph";
    }
    case "text":
      return "Selection";
    case "element":
      return "Element";
    case "file":
      return "Whole document";
    default:
      return anchor.ref ? String(anchor.ref) : anchor.page ? `Page ${anchor.page}` : "";
  }
}

export function commentMatchesCurrentVersion(
  comment: ArtifactComment,
  opts: {
    currentArtifactId: string;
    mode: string;
    textContent?: string;
    blocks?: DocumentBlock[];
    chartSpec?: ChartSpec;
  },
): "exact" | "matched" | "earlier" {
  if (comment.artifact_id === opts.currentArtifactId) return "exact";
  const a = comment.anchor || {};
  const quote = typeof a.quote === "string" ? a.quote.trim() : "";
  if (a.kind === "file" || (!a.kind && !a.ref && !quote)) return "matched";
  if (opts.mode === "chart" && opts.chartSpec && a.kind === "chart") {
    const hasSeries =
      !a.series || opts.chartSpec.series.some((s) => s.label === a.series || s.key === a.series);
    const xKey = opts.chartSpec.xKey || "label";
    const hasPoint =
      a.point == null || opts.chartSpec.data.some((row) => String(row[xKey] ?? "") === String(a.point));
    return hasSeries && hasPoint ? "matched" : "earlier";
  }
  if (opts.blocks?.length) {
    if (a.kind === "cell" && a.range) {
      const base = String(a.range).split(":")[0];
      const targetRef = (a.sheet ? `${a.sheet}!${base}` : base).toUpperCase();
      const cell = opts.blocks.find((b) => b.ref.toUpperCase() === targetRef);
      return !quote
        ? cell
          ? "matched"
          : "earlier"
        : cell && findQuote(cell.text, quote)
          ? "matched"
          : "earlier";
    }
    if (quote) return opts.blocks.some((b) => findQuote(b.text, quote)) ? "matched" : "earlier";
    if (a.kind === "paragraph" && a.ref)
      return opts.blocks.some((b) => b.ref === a.ref) ? "matched" : "earlier";
  }
  if (opts.textContent && quote) return findQuote(opts.textContent, quote) ? "matched" : "earlier";
  return "earlier";
}
