import { Crop, FileText, MapPin, MessageSquarePlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import type { PageAnchor, ReviewAnchor } from "@/lib/review";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { PdfPage } from "./PdfPage";

type PdfReviewViewerProps = {
  blobUrl: string;
  name: string;
  pageCount?: number | null;
  initialPage?: number | null;
  comments: ArtifactComment[];
  focusAnchor?: ReviewAnchor | null;
  onRequestComment: (anchor: PageAnchor) => void;
  onClickCommentMark: (commentId: string) => void;
};

/** A PDF to read, in the browser's own viewer, and page by page as a picture to mark a region on or look at one. */
export function PdfReviewViewer({
  blobUrl,
  name,
  pageCount,
  initialPage,
  comments,
  focusAnchor,
  onRequestComment,
  onClickCommentMark,
}: PdfReviewViewerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<number>(initialPage && initialPage >= 1 ? initialPage : 1);
  const [pageView, setPageView] = useState(false); // regions are places on the page, which the browser's viewer can't show
  const [regionMode, setRegionMode] = useState(false);
  const [foundPages, setFoundPages] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  useEffect(() => {
    if (initialPage && initialPage >= 1) setPage(initialPage);
  }, [initialPage]);

  useEffect(() => {
    if (focusAnchor?.kind === "page" && typeof focusAnchor.page === "number" && focusAnchor.page >= 1) {
      setPage(focusAnchor.page);
      if (focusAnchor.w) setPageView(true);
    }
  }, [focusAnchor]);

  const pageComments = useMemo(
    () =>
      comments.filter(
        (c) => c.status === "open" && !c.deleted_at && c.anchor?.kind === "page" && Number(c.anchor.page) === page,
      ),
    [comments, page],
  );

  const commentedPages = useMemo(() => {
    const pages = new Map<number, string>();
    for (const c of comments) {
      if (c.status === "open" && !c.deleted_at && c.anchor?.kind === "page" && typeof c.anchor.page === "number") {
        if (!pages.has(c.anchor.page)) pages.set(c.anchor.page, c.comment_id);
      }
    }
    return Array.from(pages.entries()).sort((a, b) => a[0] - b[0]);
  }, [comments]);

  const finishDrag = (end: { x0: number; y0: number; x1: number; y1: number }) => {
    const x = Math.max(0, Math.min(1, Math.min(end.x0, end.x1)));
    const y = Math.max(0, Math.min(1, Math.min(end.y0, end.y1)));
    const w = Math.max(0, Math.min(1 - x, Math.abs(end.x1 - end.x0)));
    const h = Math.max(0, Math.min(1 - y, Math.abs(end.y1 - end.y0)));
    setDrag(null);
    setRegionMode(false);
    if (w >= 0.02 && h >= 0.02) {
      onRequestComment({
        kind: "page",
        page,
        x: Number(x.toFixed(4)),
        y: Number(y.toFixed(4)),
        w: Number(w.toFixed(4)),
        h: Number(h.toFixed(4)),
      });
    } else {
      onRequestComment({ kind: "page", page });
    }
  };

  const toRel = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const pages = pageCount && pageCount > 0 ? pageCount : foundPages;
  const maxPage = pages ?? 1000;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="pdf-review-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Page
            <input
              type="number"
              className="review-input"
              style={{ width: 64, height: 28 }}
              min={1}
              max={maxPage}
              value={page}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 1) setPage(Math.min(maxPage, Math.floor(n)));
              }}
            />
            {pages ? <span>of {pages}</span> : null}
          </label>
          {commentedPages.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
              {commentedPages.map(([p, cid]) => (
                <button
                  key={p}
                  type="button"
                  className={cn("review-anchor-pill is-clickable")}
                  style={p === page ? { borderColor: "var(--brand-accent)", color: "var(--brand-accent)" } : undefined}
                  onClick={() => {
                    setPage(p);
                    onClickCommentMark(cid);
                  }}
                >
                  <MapPin size={10} />
                  p.{p}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Button
            size="sm"
            variant={regionMode ? "accent" : "outline"}
            onClick={() => {
              setPageView(true);
              setRegionMode((r) => !r);
              setDrag(null);
            }}
          >
            <Crop size={12} />
            {regionMode ? `Drag on page ${page}…` : "Mark region"}
          </Button>
          {pageView && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPageView(false);
                setRegionMode(false);
                setDrag(null);
              }}
            >
              <FileText size={12} />
              Back to document
            </Button>
          )}
          <Button
            size="sm"
            variant="default"
            onClick={() => onRequestComment({ kind: "page", page })}
          >
            <MessageSquarePlus size={12} />
            Comment on Page {page}
          </Button>
        </div>
      </div>

      <div className="pdf-stage">
        {!pageView ? (
          <iframe
            key={`${blobUrl}#page=${page}`}
            className="pdf-iframe artifact-pdf-frame"
            src={`${blobUrl}#page=${page}`}
            title={name}
            style={{ width: "100%", height: "100%", minHeight: 520, border: 0, flex: 1 }}
          />
        ) : (
          <PdfPage url={blobUrl} page={page} onPageCount={setFoundPages}>
            <div ref={stageRef} style={{ position: "absolute", inset: 0 }}>
              {/* Clickable region pins for open comments on this page */}
              {!regionMode &&
                pageComments
                  .filter((c) => typeof c.anchor?.w === "number" && c.anchor.w > 0)
                  .map((c) => (
                    <button
                      key={c.comment_id}
                      type="button"
                      className="pdf-region-pin"
                      title={`${c.author_name || c.author}: ${c.body}`}
                      aria-label={`Open comment by ${c.author_name || c.author}`}
                      style={{
                        left: `${Number(c.anchor.x) * 100}%`,
                        top: `${Number(c.anchor.y) * 100}%`,
                        width: `${Number(c.anchor.w) * 100}%`,
                        height: `${Number(c.anchor.h) * 100}%`,
                      }}
                      onClick={() => onClickCommentMark(c.comment_id)}
                    />
                  ))}

              {/* Drag-to-select region overlay */}
              {regionMode && (
                <div
                  className="pdf-region-overlay"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pt = toRel(e);
                    setDrag({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
                  }}
                  onPointerMove={(e) => {
                    if (!drag) return;
                    const pt = toRel(e);
                    setDrag((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
                  }}
                  onPointerUp={(e) => {
                    if (!drag) return;
                    const pt = toRel(e);
                    finishDrag({ ...drag, x1: pt.x, y1: pt.y });
                  }}
                >
                  {drag && (
                    <div
                      className="pdf-region-box"
                      style={{
                        left: `${Math.min(drag.x0, drag.x1) * 100}%`,
                        top: `${Math.min(drag.y0, drag.y1) * 100}%`,
                        width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
                        height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
                      }}
                    />
                  )}
                </div>
              )}
            </div>
          </PdfPage>
        )}
      </div>
    </div>
  );
}
