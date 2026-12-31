import type { ReactNode, RefObject } from "react";
import { type PdfSelection, type Opened, type Size, type PdfQuote, GAP } from "./pdf-document-types";
import { usePdfInteraction } from "./usePdfInteraction";
import { usePdfSearch } from "./usePdfSearch";
import { cn } from "@/lib/utils";
import { usePageRendering } from "./usePageRendering";

type PdfPagesProps = {
  selectionAction: ((selection: PdfSelection, done: () => void) => ReactNode) | undefined;
  overlay: ((page: number) => ReactNode) | undefined;
  selection: (PdfSelection & { x: number; y: number }) | null;
  opened: Opened | null;
  error: string;
  sizes: Record<number, Size>;
  found: { quote: PdfQuote; page: number }[];
  hits: { page: number; nth: number }[] | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  count: number;
  first: Size;
  scale: number;
  tops: number[];
  onScroll: () => void;
  pdfSearch: ReturnType<typeof usePdfSearch>;
  pdfInteraction: ReturnType<typeof usePdfInteraction>;
  shown: number[];
  widest: number;
};
export function PdfPages({
  selectionAction,
  overlay,
  selection,
  opened,
  error,
  sizes,
  found,
  hits,
  scrollRef,
  count,
  first,
  scale,
  tops,
  onScroll,
  pdfSearch,
  pdfInteraction,
  shown,
  widest,
}: PdfPagesProps) {
  const { finding, query, hit } = pdfSearch;
  const { onMarked, onSize, readSelection, endSelection } = pdfInteraction;

  return (
    <div
      ref={scrollRef}
      className="pdf-doc-scroll relative flex-1 min-h-0 overflow-auto bg-[var(--surface-subtle)] outline-none [overflow-anchor:none]"
      tabIndex={-1}
      onScroll={onScroll}
      onMouseUp={() => window.setTimeout(readSelection, 0)}
    >
      {error ? (
        <div className="alert-box m-4" role="alert">
          {error}
        </div>
      ) : !opened || !scale ? (
        <div className="lbl p-6" role="status">
          Opening the document…
        </div>
      ) : (
        <div style={{ position: "relative", height: tops[count], minWidth: widest + 2 * GAP }}>
          {shown.map((p) => (
            <PdfPageView
              key={p}
              opened={opened}
              page={p}
              top={tops[p - 1]!}
              size={sizes[p] ?? first!}
              scale={scale}
              quotes={found.filter((f) => f.page === p).map((f) => f.quote)}
              query={finding && hits ? query : ""}
              nth={hits?.[hit]?.page === p ? hits[hit]!.nth : null}
              onSize={onSize}
              onMarked={onMarked}
            >
              {overlay?.(p)}
            </PdfPageView>
          ))}
          {selection && selectionAction && (
            <div
              className="absolute z-12 flex gap-1 rounded-[10px] border border-[var(--line-strong)] bg-[var(--popover)] p-1 shadow-[var(--shadow-float)]"
              style={{ left: selection.x, top: selection.y }}
              onMouseUp={(e) => e.stopPropagation()}
            >
              {selectionAction({ text: selection.text, page: selection.page }, endSelection)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
export function PdfPageView({
  opened,
  page,
  top,
  size,
  scale,
  quotes,
  query,
  nth,
  onSize,
  onMarked,
  children,
}: {
  opened: Opened;
  page: number;
  top: number;
  size: Size;
  scale: number;
  quotes: PdfQuote[];
  query: string;
  nth: number | null;
  onSize: (page: number, size: Size) => void;
  onMarked: (page: number, kind: "quote" | "hit", top: number, height: number) => void;
  children?: ReactNode;
}) {
  const { canvasRef, textRef, failed, boxRef, marks } = usePageRendering({
    opened,
    page,
    scale,
    quotes,
    query,
    nth,
    onSize,
    onMarked,
  });
  return (
    <div
      ref={boxRef}
      className="pdf-page absolute inset-x-0 mx-auto overflow-hidden bg-white shadow-[0_1px_4px_rgb(0_0_0/0.25)]"
      data-pdf-page={page}
      style={{
        top,
        width: size.width * scale,
        height: size.height * scale,
        ["--total-scale-factor" as string]: scale,
        ["--scale-round-x" as string]: "1px",
        ["--scale-round-y" as string]: "1px",
      }}
    >
      <canvas ref={canvasRef} aria-label={`Page ${page}`} role="img" />
      <div className="pointer-events-none absolute inset-0 mix-blend-multiply" aria-hidden>
        {marks.map((m, i) => (
          <span
            key={i}
            className={cn(
              "absolute rounded-[3px]",
              m.kind === "active"
                ? "bg-[#fde047] shadow-[0_0_0_2px_#fde047]"
                : m.kind === "hit"
                  ? "bg-[#bfdbfe]"
                  : m.kind === "hit-now"
                    ? "bg-[#fdba74] shadow-[0_0_0_2px_#fdba74]"
                    : "bg-[#fef3c7] shadow-[0_0_0_2px_#fef3c7]",
            )}
            style={{ left: m.left, top: m.top, width: m.width, height: m.height }}
          />
        ))}
      </div>
      {marks
        .filter((m) => m.kind === "active" || m.kind === "hit-now")
        .map((m, i) => (
          <span
            key={i}
            aria-hidden
            className={cn(
              "pointer-events-none absolute rounded border-[1.5px]",
              m.kind === "hit-now" ? "border-[#f97316]" : "border-[#eab308]",
            )}
            style={{ left: m.left - 3, top: m.top - 3, width: m.width + 6, height: m.height + 6 }}
          />
        ))}
      <div ref={textRef} />
      {failed && (
        <div className="lbl absolute inset-0 p-6 text-[#52525b]" role="alert">
          Page {page} can&apos;t be drawn.
        </div>
      )}
      {children}
    </div>
  );
}
