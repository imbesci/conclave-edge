import { type Dispatch, forwardRef, type SetStateAction, useRef, useState, type ReactNode } from "react";

import "./pdf-document.css";
import {
  type PdfQuote,
  type PdfSelection,
  type PdfDocumentHandle,
  GAP,
  type Opened,
  type Size,
} from "./pdf-document-types";
import { usePdfRoom } from "./usePdfRoom";
import { usePdfPages } from "./usePdfPages";
import { usePdfSearch } from "./usePdfSearch";
import { usePdfInteraction } from "./usePdfInteraction";
import { PdfPageControls } from "./PdfPageControls";
import { PdfFindBar } from "./PdfFindBar";
import { PdfPages } from "./PdfPages";

type PdfDocumentProps = {
  url: string;
  spaceId?: string;
  artifactId?: string;
  page?: number | null;
  target?: string | number;
  quotes?: PdfQuote[];
  onPageCount?: (n: number) => void;
  onPageChange?: (page: number) => void;
  onQuoteFound?: (found: boolean) => void;
  onLoadError?: () => void;
  selectionAction?: (selection: PdfSelection, done: () => void) => ReactNode;
  overlay?: (page: number) => ReactNode;
  tools?: ReactNode;
};

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4];
type PdfToolbarProps = {
  tools: ReactNode;
  current: number;
  hits: { page: number; nth: number }[] | null;
  count: number;
  zoom: number | null;
  setZoom: Dispatch<SetStateAction<number | null>>;
  scale: number;
  goToPage: (p: number) => void;
  pdfSearch: ReturnType<typeof usePdfSearch>;
  pdfInteraction: ReturnType<typeof usePdfInteraction>;
  zoomBy: (dir: 1 | -1) => void;
  pageInput: string | null;
  setPageInput: Dispatch<SetStateAction<string | null>>;
};

function PdfToolbar({
  tools,
  current,
  hits,
  count,
  zoom,
  setZoom,
  scale,
  goToPage,
  pdfSearch,
  pdfInteraction,
  zoomBy,
  pageInput,
  setPageInput,
}: PdfToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--line)] bg-[var(--card)] px-3 py-1.5 max-sm:gap-x-1.5 max-sm:px-2.5 max-sm:py-1">
      <PdfPageControls
        current={current}
        count={count}
        zoom={zoom}
        setZoom={setZoom}
        scale={scale}
        goToPage={goToPage}
        zoomBy={zoomBy}
        pageInput={pageInput}
        setPageInput={setPageInput}
      />
      <PdfFindBar tools={tools} hits={hits} pdfSearch={pdfSearch} pdfInteraction={pdfInteraction} />
    </div>
  );
}

export const PdfDocument = forwardRef<PdfDocumentHandle, PdfDocumentProps>(function PdfDocument(
  {
    url,
    spaceId,
    artifactId,
    page = null,
    target = "",
    quotes = [],
    onPageCount,
    onPageChange,
    onQuoteFound,
    onLoadError,
    selectionAction,
    overlay,
    tools,
  },
  ref,
) {
  const callbacks = useRef({ onPageCount, onPageChange, onQuoteFound, onLoadError });
  callbacks.current = { onPageCount, onPageChange, onQuoteFound, onLoadError };
  const [selection, setSelection] = useState<(PdfSelection & { x: number; y: number }) | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState("");
  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const [fallbackSize, setFallbackSize] = useState<Size | null>(null);
  const [current, setCurrent] = useState(1);
  const textsRef = useRef(new Map<number, string[]>());
  const [found, setFound] = useState<{ quote: PdfQuote; page: number }[]>([]);
  const [hits, setHits] = useState<{ page: number; nth: number }[] | null>(null);
  const { scrollRef, room } = usePdfRoom({
    url,
    spaceId,
    artifactId,
    page,
    callbacks,
    setOpened,
    setError,
    setSizes,
    setFallbackSize,
    setCurrent,
    textsRef,
    setFound,
    setHits,
    setSelection,
  });
  const count = opened?.doc.numPages ?? 0;
  const first = fallbackSize ?? sizes[1] ?? Object.values(sizes)[0];
  const fit = first && room > 40 ? Math.min(2.2, (room - 2 * GAP) / first.width) : 0;
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fit;
  const pdfPages = usePdfPages({
    callbacks,
    sizes,
    current,
    setCurrent,
    scrollRef,
    room,
    count,
    first,
    scale,
  });
  const { tops, topsRef, view, onScroll, goToPage } = pdfPages;
  const pdfSearch = usePdfSearch({
    url,
    page,
    target,
    quotes,
    callbacks,
    opened,
    textsRef,
    setFound,
    setHits,
    pdfPages,
  });

  const pdfInteraction = usePdfInteraction({
    selectionAction,
    ref,
    setSizes,
    setHits,
    selection,
    setSelection,
    scrollRef,
    topsRef,
    goToPage,
    pdfSearch,
  });

  const zoomBy = (dir: 1 | -1) => {
    const next =
      dir > 0 ? ZOOMS.find((z) => z > scale + 0.01) : [...ZOOMS].reverse().find((z) => z < scale - 0.01);
    if (next) setZoom(next);
  };
  const shown = [];
  for (let p = view.from; p <= view.to && p <= count; p++) if (p >= 1) shown.push(p);
  const widest = Math.max(0, ...shown.map((p) => ((sizes[p] ?? first)?.width ?? 0) * scale));
  const [pageInput, setPageInput] = useState<string | null>(null);
  return (
    <div className="flex h-full min-w-0 min-h-0 flex-1 flex-col" data-testid="pdf-document">
      <PdfToolbar
        tools={tools}
        current={current}
        hits={hits}
        count={count}
        zoom={zoom}
        setZoom={setZoom}
        scale={scale}
        goToPage={goToPage}
        pdfSearch={pdfSearch}
        pdfInteraction={pdfInteraction}
        zoomBy={zoomBy}
        pageInput={pageInput}
        setPageInput={setPageInput}
      />

      <PdfPages
        selectionAction={selectionAction}
        overlay={overlay}
        selection={selection}
        opened={opened}
        error={error}
        sizes={sizes}
        found={found}
        hits={hits}
        scrollRef={scrollRef}
        count={count}
        first={first}
        scale={scale}
        tops={tops}
        onScroll={onScroll}
        pdfSearch={pdfSearch}
        pdfInteraction={pdfInteraction}
        shown={shown}
        widest={widest}
      />
    </div>
  );
});
