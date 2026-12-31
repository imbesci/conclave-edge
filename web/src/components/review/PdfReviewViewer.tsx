import { Crop, MapPin, MessageSquarePlus } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import type { PageAnchor, ReviewAnchor } from "@/lib/review";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { PdfDocument } from "./PdfDocument";

type PdfReviewViewerProps = {
  blobUrl: string;
  spaceId: string;
  artifactId: string;
  initialPage?: number | null;
  highlight?: string | null;
  comments: ArtifactComment[];
  focusAnchor?: ReviewAnchor | null;
  onQuoteMissing?: () => void;
  onRequestComment?: (anchor: PageAnchor) => void;
  onClickCommentMark: (commentId: string) => void;
};

type UsePdfCommentsOptions = {
  initialPage: number | null | undefined;
  highlight: string | null | undefined;
  comments: ArtifactComment[];
  focusAnchor: ReviewAnchor | null | undefined;
  onRequestComment: ((anchor: PageAnchor) => void) | undefined;
  focus: { page: number | null; seq: number; quoted: boolean };
  goTo: (p: number, quoted?: boolean) => void;
};

function usePdfComments({
  initialPage,
  highlight,
  comments,
  focusAnchor,
  onRequestComment,
  focus,
  goTo,
}: UsePdfCommentsOptions) {
  useEffect(() => {
    if (initialPage && initialPage >= 1) goTo(initialPage, true);
  }, [initialPage]);
  useEffect(() => {
    if (focusAnchor?.kind === "page" && typeof focusAnchor.page === "number" && focusAnchor.page >= 1) {
      goTo(focusAnchor.page);
    }
  }, [focusAnchor]);
  const quotes = useMemo(
    () => (highlight?.trim() && focus.quoted ? [{ quote: highlight, page: initialPage, active: true }] : []),
    [highlight, focus.quoted, initialPage],
  );
  const openHere = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at && c.anchor?.kind === "page"),
    [comments],
  );
  const commentedPages = useMemo(() => {
    const pages = new Map<number, string>();
    for (const c of openHere) {
      if (typeof c.anchor?.page === "number" && !pages.has(c.anchor.page))
        pages.set(c.anchor.page, c.comment_id);
    }
    return Array.from(pages.entries()).sort((a, b) => a[0] - b[0]);
  }, [openHere]);
  const [regionMode, setRegionMode] = useState(false);
  const [drag, setDrag] = useState<{ page: number; x0: number; y0: number; x1: number; y1: number } | null>(
    null,
  );
  const finishDrag = (page: number, end: { x0: number; y0: number; x1: number; y1: number }) => {
    const x = Math.max(0, Math.min(1, Math.min(end.x0, end.x1)));
    const y = Math.max(0, Math.min(1, Math.min(end.y0, end.y1)));
    const w = Math.max(0, Math.min(1 - x, Math.abs(end.x1 - end.x0)));
    const h = Math.max(0, Math.min(1 - y, Math.abs(end.y1 - end.y0)));
    setDrag(null);
    setRegionMode(false);
    if (w >= 0.02 && h >= 0.02) {
      onRequestComment?.({
        kind: "page",
        page,
        x: Number(x.toFixed(4)),
        y: Number(y.toFixed(4)),
        w: Number(w.toFixed(4)),
        h: Number(h.toFixed(4)),
      });
    } else {
      onRequestComment?.({ kind: "page", page });
    }
  };
  const toRel = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };
  return { quotes, openHere, commentedPages, regionMode, setRegionMode, drag, setDrag, finishDrag, toRel };
}

type MarkRegionButtonProps = {
  onRequestComment: (anchor: PageAnchor) => void;
  regionMode: boolean;
  setRegionMode: Dispatch<SetStateAction<boolean>>;
  setDrag: Dispatch<SetStateAction<{ page: number; x0: number; y0: number; x1: number; y1: number } | null>>;
  page: number;
};

function MarkRegionButton({
  onRequestComment,
  regionMode,
  setRegionMode,
  setDrag,
  page,
}: MarkRegionButtonProps) {
  return (
    <>
      <Button
        size="sm"
        variant={regionMode ? "accent" : "outline"}
        className={cn("border max-sm:h-7 max-sm:w-7 max-sm:px-0", regionMode && "border-transparent")}
        aria-label={regionMode ? "Drag on a page to mark region" : "Mark region"}
        title={regionMode ? "Drag on a page to mark a region" : "Mark region"}
        onClick={() => {
          setRegionMode((r) => !r);
          setDrag(null);
        }}
      >
        <Crop size={13} />
        <span className="max-sm:hidden after:invisible after:block after:h-0 after:overflow-hidden after:content-['Drag_a_box…']">
          {regionMode ? "Drag a box…" : "Mark region"}
        </span>
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="max-sm:h-7 max-sm:w-7 max-sm:px-0"
        aria-label={`Comment on page ${page}`}
        title={`Comment on page ${page}`}
        onClick={() => onRequestComment({ kind: "page", page })}
      >
        <MessageSquarePlus size={13} />
        <span className="max-sm:hidden">Comment on page {page}</span>
      </Button>
    </>
  );
}

type PageCommentMarksProps = {
  onClickCommentMark: (commentId: string) => void;
  openHere: ArtifactComment[];
  regionMode: boolean;
  drag: { page: number; x0: number; y0: number; x1: number; y1: number } | null;
  setDrag: Dispatch<SetStateAction<{ page: number; x0: number; y0: number; x1: number; y1: number } | null>>;
  finishDrag: (page: number, end: { x0: number; y0: number; x1: number; y1: number }) => void;
  toRel: (e: React.PointerEvent<HTMLDivElement>) => { x: number; y: number };
  p: number;
};

function PageCommentMarks({
  onClickCommentMark,
  openHere,
  regionMode,
  drag,
  setDrag,
  finishDrag,
  toRel,
  p,
}: PageCommentMarksProps) {
  return (
    <>
      {!regionMode &&
        openHere
          .filter((c) => Number(c.anchor?.page) === p && typeof c.anchor?.w === "number" && c.anchor.w > 0)
          .map((c) => (
            <button
              key={c.comment_id}
              type="button"
              className="absolute z-[6] cursor-pointer rounded-[3px] border-2 border-[var(--brand-accent)] bg-[rgba(250,204,21,0.22)]"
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
      {regionMode && (
        <div
          className="pdf-region-overlay absolute inset-0 z-10 touch-none cursor-crosshair bg-[rgba(37,99,235,0.04)]"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const pt = toRel(e);
            setDrag({ page: p, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
          }}
          onPointerMove={(e) => {
            if (!drag) return;
            const pt = toRel(e);
            setDrag((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
          }}
          onPointerUp={(e) => {
            if (!drag) return;
            const pt = toRel(e);
            finishDrag(p, { ...drag, x1: pt.x, y1: pt.y });
          }}
        >
          {drag?.page === p && (
            <div
              className="pointer-events-none absolute rounded-[3px] border-2 border-[var(--brand-accent)] bg-[rgba(37,99,235,0.14)]"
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
    </>
  );
}

export function PdfReviewViewer({
  blobUrl,
  spaceId,
  artifactId,
  initialPage,
  highlight,
  comments,
  focusAnchor,
  onQuoteMissing,
  onRequestComment,
  onClickCommentMark,
}: PdfReviewViewerProps) {
  const [focus, setFocus] = useState<{ page: number | null; seq: number; quoted: boolean }>({
    page: initialPage ?? null,
    seq: 0,
    quoted: true,
  });
  const goTo = (p: number, quoted = false) => setFocus((f) => ({ page: p, seq: f.seq + 1, quoted }));
  const { quotes, openHere, commentedPages, regionMode, setRegionMode, drag, setDrag, finishDrag, toRel } =
    usePdfComments({ initialPage, highlight, comments, focusAnchor, onRequestComment, focus, goTo });
  const [page, setPage] = useState(1);
  const [notFound, setNotFound] = useState(false);
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      {(commentedPages.length > 0 || notFound) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-3 py-[7px]">
          {notFound && (
            <span className="lbl">
              The quoted words aren&apos;t on the pages as text. See Extracted text.
            </span>
          )}
          {commentedPages.map(([p, cid]) => (
            <button
              key={p}
              type="button"
              className="review-anchor-pill is-clickable"
              style={
                p === page ? { borderColor: "var(--brand-accent)", color: "var(--brand-accent)" } : undefined
              }
              onClick={() => {
                goTo(p);
                onClickCommentMark(cid);
              }}
            >
              <MapPin size={10} />
              p.{p}
            </button>
          ))}
        </div>
      )}
      <PdfDocument
        url={blobUrl}
        spaceId={spaceId}
        artifactId={artifactId}
        page={focus.page}
        target={focus.seq}
        quotes={quotes}
        onPageChange={setPage}
        onQuoteFound={(found) => {
          setNotFound(!found && Boolean(highlight));
          if (!found && highlight) onQuoteMissing?.();
        }}
        onLoadError={() => {
          if ((initialPage && initialPage >= 1) || highlight) onQuoteMissing?.();
        }}
        tools={
          onRequestComment && (
            <MarkRegionButton
              onRequestComment={onRequestComment}
              regionMode={regionMode}
              setRegionMode={setRegionMode}
              setDrag={setDrag}
              page={page}
            />
          )
        }
        overlay={(p) => (
          <PageCommentMarks
            onClickCommentMark={onClickCommentMark}
            openHere={openHere}
            regionMode={regionMode}
            drag={drag}
            setDrag={setDrag}
            finishDrag={finishDrag}
            toRel={toRel}
            p={p}
          />
        )}
      />
    </div>
  );
}
