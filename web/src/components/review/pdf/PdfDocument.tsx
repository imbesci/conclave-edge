import {
  type Dispatch,
  forwardRef,
  type SetStateAction,
  useRef,
  useState,
  type ReactNode,
  type ForwardedRef,
  type RefObject,
} from "react";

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

type UsePdfReadingOptions = {
  url: string;
  page: number | null;
  target: string | number;
  quotes: PdfQuote[];
  selectionAction: ((selection: PdfSelection, done: () => void) => ReactNode) | undefined;
  ref: ForwardedRef<PdfDocumentHandle>;
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  selection: (PdfSelection & { x: number; y: number }) | null;
  setSelection: Dispatch<SetStateAction<(PdfSelection & { x: number; y: number }) | null>>;
  opened: Opened | null;
  sizes: Record<number, Size>;
  setSizes: Dispatch<SetStateAction<Record<number, Size>>>;
  current: number;
  setCurrent: Dispatch<SetStateAction<number>>;
  textsRef: RefObject<Map<number, string[]>>;
  setFound: Dispatch<SetStateAction<{ quote: PdfQuote; page: number }[]>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  pdfRoom: ReturnType<typeof usePdfRoom>;
  count: number;
  first: Size;
  setZoom: Dispatch<SetStateAction<number | null>>;
  scale: number;
};

function usePdfReading({
  url,
  page,
  target,
  quotes,
  selectionAction,
  ref,
  callbacks,
  selection,
  setSelection,
  opened,
  sizes,
  setSizes,
  current,
  setCurrent,
  textsRef,
  setFound,
  setHits,
  pdfRoom,
  count,
  first,
  setZoom,
  scale,
}: UsePdfReadingOptions) {
  const { scrollRef, room } = pdfRoom;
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
  const { topsRef, goToPage } = pdfPages;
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
  return { pdfPages, pdfSearch, pdfInteraction, zoomBy };
}

function usePdfView(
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
  }: PdfDocumentProps,
  ref: ForwardedRef<PdfDocumentHandle>,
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
  const pdfRoom = usePdfRoom({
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
  const { scrollRef, room } = pdfRoom;
  const count = opened?.doc.numPages ?? 0;
  const first = fallbackSize ?? sizes[1] ?? Object.values(sizes)[0];
  const fit = first && room > 40 ? Math.min(2.2, (room - 2 * GAP) / first.width) : 0;
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fit;
  const { pdfPages, pdfSearch, pdfInteraction, zoomBy } = usePdfReading({
    url,
    page,
    target,
    quotes,
    selectionAction,
    ref,
    callbacks,
    selection,
    setSelection,
    opened,
    sizes,
    setSizes,
    current,
    setCurrent,
    textsRef,
    setFound,
    setHits,
    pdfRoom,
    count,
    first,
    setZoom,
    scale,
  });

  return {
    selection,
    opened,
    error,
    sizes,
    current,
    found,
    hits,
    scrollRef,
    count,
    first,
    zoom,
    setZoom,
    scale,
    pdfPages,
    pdfSearch,
    pdfInteraction,
    zoomBy,
  };
}

export const PdfDocument = forwardRef<PdfDocumentHandle, PdfDocumentProps>(function PdfDocument(props, ref) {
  const { selectionAction, overlay, tools } = props;
  const {
    selection,
    opened,
    error,
    sizes,
    current,
    found,
    hits,
    scrollRef,
    count,
    first,
    zoom,
    setZoom,
    scale,
    pdfPages,
    pdfSearch,
    pdfInteraction,
    zoomBy,
  } = usePdfView(props, ref);
  const { tops, view, onScroll, goToPage } = pdfPages;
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
