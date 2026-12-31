import { ChevronDown, ChevronUp, Minus, MoveHorizontal, Plus, Search, X } from "lucide-react";
import {
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import { api, authHeaders, type ScannedLine } from "@/lib/api";
import { findAll, findQuoteRanges, type TextRange } from "@/lib/pdf-text";
import { cn } from "@/lib/utils";
import { preloadPdfViewer, type PdfJsModule } from "@/lib/viewer-preload";
import { Button } from "../ui/primitives";
import "./pdf-document.css";

type PdfJs = PdfJsModule;

export type PdfQuote = { quote: string; page?: number | null; active?: boolean };
export type PdfSelection = { text: string; page: number };
export type PdfDocumentHandle = { goToPage: (page: number) => void; find: (words?: string) => void };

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

const ASSETS = "/assets/pdf";
const GAP = 14;
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const CANT_OPEN = "This PDF can't be shown here. Download it to read it.";

type Opened = {
  pdfjs: PdfJs;
  doc: PDFDocumentProxy;
  url: string;
  linesOf: (page: number) => Promise<ScannedLine[] | null>;
};
type Size = { width: number; height: number };

function scanReader(spaceId?: string, artifactId?: string): Opened["linesOf"] {
  if (!spaceId || !artifactId) return async () => null;
  const scanned = api.scannedPages(spaceId, artifactId).then(
    (r) => new Set(r.pages),
    () => new Set<number>(),
  );
  const known = new Map<number, Promise<ScannedLine[]>>();
  return async (p) => {
    if (!(await scanned).has(p)) return null;
    let lines = known.get(p);
    if (!lines) {
      lines = api.scannedLines(spaceId, artifactId, p).then((r) => r.lines);
      known.set(p, lines);
      lines.catch(() => known.delete(p));
    }
    return lines;
  };
}

function layLines(into: HTMLElement, lines: ScannedLine[], width: number, height: number): HTMLElement[] {
  const spans = lines.map(([str, x, y, w, h]) => {
    const span = document.createElement("span");
    span.textContent = str;
    span.className = "scan-line";
    const down = h * height > 1.5 * w * width && str.length > 2;
    if (down) span.style.writingMode = "vertical-rl";
    span.style.left = `${x * width}px`;
    span.style.top = `${y * height}px`;
    span.style.fontSize = `${down ? w * width : h * height}px`;
    return { span, down, long: down ? h * height : w * width };
  });
  into.append(...spans.flatMap((s) => [s.span, document.createElement("br")]));
  const natural = spans.map((s) => (s.down ? s.span.offsetHeight : s.span.offsetWidth));
  spans.forEach((s, i) => {
    if (natural[i]) s.span.style.transform = `scale${s.down ? "Y" : "X"}(${s.long / natural[i]!})`;
  });
  return spans.map((s) => s.span);
}

type UsePdfRoomOptions = {
  url: string;
  spaceId: string | undefined;
  artifactId: string | undefined;
  page: number | null;
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  setOpened: Dispatch<SetStateAction<Opened | null>>;
  setError: Dispatch<SetStateAction<string>>;
  setSizes: Dispatch<SetStateAction<Record<number, Size>>>;
  setFallbackSize: Dispatch<SetStateAction<Size | null>>;
  setCurrent: Dispatch<SetStateAction<number>>;
  textsRef: RefObject<Map<number, string[]>>;
  setFound: Dispatch<SetStateAction<{ quote: PdfQuote; page: number }[]>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  setSelection: Dispatch<SetStateAction<(PdfSelection & { x: number; y: number }) | null>>;
};

function usePdfRoom({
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
}: UsePdfRoomOptions) {
  useEffect(() => {
    let live = true;
    let loadingTask: ReturnType<PdfJs["getDocument"]> | null = null;
    let doc: PDFDocumentProxy | null = null;
    setOpened(null);
    setError("");
    setSizes({});
    setFallbackSize(null);
    setCurrent(1);
    setFound([]);
    setHits(null);
    setSelection(null);
    textsRef.current = new Map();
    (async () => {
      const linesOf = scanReader(spaceId, artifactId);
      const pdfjs = await preloadPdfViewer();
      if (!live) return;
      const isRemote = !url.startsWith("blob:") && !url.startsWith("data:");
      loadingTask = pdfjs.getDocument({
        url,
        ...(isRemote
          ? {
              httpHeaders: authHeaders(),
              withCredentials: true,
              disableAutoFetch: true,
              disableStream: true,
              rangeChunkSize: 256 * 1024,
            }
          : {}),
        wasmUrl: `${ASSETS}/wasm/`,
        cMapUrl: `${ASSETS}/cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${ASSETS}/standard_fonts/`,
        iccUrl: `${ASSETS}/iccs/`,
      });
      doc = await loadingTask.promise;
      if (!live) return void loadingTask.destroy();
      const initialTarget = page && page >= 1 ? Math.min(page, doc.numPages) : 1;
      const first = (await doc.getPage(initialTarget)).getViewport({ scale: 1 });
      if (!live) return void loadingTask.destroy();
      const initialSize = { width: first.width, height: first.height };
      setFallbackSize(initialSize);
      setSizes({ [initialTarget]: initialSize });
      setOpened({ pdfjs, doc, url, linesOf });
      callbacks.current.onPageCount?.(doc.numPages);
    })().catch(() => {
      if (!live) return;
      setError(CANT_OPEN);
      callbacks.current.onQuoteFound?.(false);
      callbacks.current.onLoadError?.();
    });
    return () => {
      live = false;
      void (doc?.loadingTask ?? loadingTask)?.destroy();
    };
  }, [url]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { scrollRef, room };
}

type UsePdfPagesOptions = {
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  sizes: Record<number, Size>;
  current: number;
  setCurrent: Dispatch<SetStateAction<number>>;
  scrollRef: RefObject<HTMLDivElement | null>;
  room: number;
  count: number;
  first: Size;
  scale: number;
};

function usePdfPages({
  callbacks,
  sizes,
  current,
  setCurrent,
  scrollRef,
  room,
  count,
  first,
  scale,
}: UsePdfPagesOptions) {
  const tops = useMemo(() => {
    const out: number[] = [];
    let y = GAP;
    for (let p = 1; p <= count; p++) {
      out.push(y);
      y += ((sizes[p] ?? first)?.height ?? 0) * scale + GAP;
    }
    out.push(y);
    return out;
  }, [count, sizes, first, scale]);
  const topsRef = useRef(tops);
  const placeRef = useRef<{ page: number; share: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const place = placeRef.current;
    if (el && place && topsRef.current !== tops && tops.length > place.page) {
      const top = tops[place.page - 1]!;
      el.scrollTop = top + place.share * (tops[place.page]! - top);
    }
    topsRef.current = tops;
  }, [tops]);
  const [view, setView] = useState({ from: 0, to: 0 });
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || topsRef.current.length < 2) return;
    const all = topsRef.current;
    const at = (y: number) => {
      let lo = 0;
      let hi = all.length - 2;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (all[mid]! <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    const height = el.clientHeight || 800;
    const top = at(el.scrollTop);
    placeRef.current = {
      page: top,
      share: (el.scrollTop - all[top - 1]!) / Math.max(1, all[top]! - all[top - 1]!),
    };
    setView({ from: at(el.scrollTop - height), to: at(el.scrollTop + 2 * height) });
    const middle = at(el.scrollTop + height * 0.4);
    setCurrent((p) => (p === middle ? p : middle));
  }, []);
  useEffect(onScroll, [onScroll, tops, room]);
  useEffect(() => {
    if (count) callbacks.current.onPageChange?.(current);
  }, [current, count]);
  const goToPage = useCallback(
    (p: number) => {
      const el = scrollRef.current;
      const all = topsRef.current;
      if (!el || all.length < 2) return;
      const n = Math.max(1, Math.min(all.length - 1, Math.floor(p)));
      el.scrollTop = Math.max(0, all[n - 1]! - GAP / 2);
      onScroll();
    },
    [onScroll],
  );
  return { tops, topsRef, placeRef, view, onScroll, goToPage };
}

type UsePdfSearchOptions = {
  url: string;
  page: number | null;
  target: string | number;
  quotes: PdfQuote[];
  callbacks: RefObject<{
    onPageCount: ((n: number) => void) | undefined;
    onPageChange: ((page: number) => void) | undefined;
    onQuoteFound: ((found: boolean) => void) | undefined;
    onLoadError: (() => void) | undefined;
  }>;
  opened: Opened | null;
  textsRef: RefObject<Map<number, string[]>>;
  setFound: Dispatch<SetStateAction<{ quote: PdfQuote; page: number }[]>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  placeRef: RefObject<{ page: number; share: number } | null>;
  view: { from: number; to: number };
  goToPage: (p: number) => void;
};

function usePdfSearch({
  url,
  page,
  target,
  quotes,
  callbacks,
  opened,
  textsRef,
  setFound,
  setHits,
  placeRef,
  view,
  goToPage,
}: UsePdfSearchOptions) {
  const textOf = useCallback(async (from: Opened, p: number): Promise<string[]> => {
    const known = textsRef.current.get(p);
    if (known) return known;
    const lines = await from.linesOf(p);
    const items = lines
      ? lines.map((l) => l[0])
      : (await (await from.doc.getPage(p)).getTextContent()).items.flatMap((i) =>
          "str" in i ? [i.str] : [],
        );
    textsRef.current.set(p, items);
    return items;
  }, []);
  const quotesKey = JSON.stringify(quotes);
  const goalRef = useRef<{ page: number; quote: string | null } | null>(null);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!opened || opened.url !== url) return;
    let live = true;
    goalRef.current = null;
    setHits(null);
    setQuery("");
    setFinding(false);
    const active = quotes.find((q) => q.active);
    const start = active?.page ?? page;
    if (start) goToPage(start);
    else if (!active) goToPage(1);
    (async () => {
      const pages = Array.from({ length: opened.doc.numPages }, (_, i) => i + 1);
      const at: { quote: PdfQuote; page: number }[] = [];
      for (const quote of quotes) {
        const hint = quote.page && quote.page <= pages.length ? quote.page : null;
        const near = hint ? [hint, hint - 1, hint + 1].filter((p) => p >= 1 && p <= pages.length) : [];
        const order = quote.active ? [...near, ...pages.filter((p) => !near.includes(p))] : near;
        for (const p of order) {
          const items = await textOf(opened, p);
          if (!live) return;
          if (!findQuoteRanges(items, quote.quote).length) continue;
          at.push({ quote, page: p });
          break;
        }
      }
      const main = at.find((f) => f.quote.active);
      if (main) goalRef.current = { page: main.page, quote: main.quote.quote };
      setFound(at);
      if (main && main.page !== start) goToPage(main.page);
      if (active) callbacks.current.onQuoteFound?.(Boolean(main));
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [opened, url, page, target, quotesKey]);
  useEffect(() => {
    if (!opened || !finding || !query.trim()) {
      setHits(null);
      return;
    }
    let live = true;
    const wait = window.setTimeout(async () => {
      const all: { page: number; nth: number }[] = [];
      for (let p = 1; p <= opened.doc.numPages && all.length < 1000; p++) {
        const items = await textOf(opened, p).catch(() => [] as string[]);
        if (!live) return;
        findAll(items, query).forEach((_, nth) => all.push({ page: p, nth }));
      }
      setHits(all);
      const next = all.findIndex((h) => h.page >= (placeRef.current?.page ?? 1));
      showHit(all, next < 0 ? 0 : next);
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [opened, finding, query, textOf]);
  const [hit, setHit] = useState(0);
  const showHit = (all: { page: number; nth: number }[], i: number) => {
    if (!all.length) return;
    const n = (i + all.length) % all.length;
    setHit(n);
    goalRef.current = { page: all[n]!.page, quote: null };
    if (all[n]!.page < view.from || all[n]!.page > view.to) goToPage(all[n]!.page);
  };
  return { goalRef, finding, setFinding, query, setQuery, showHit, hit };
}

type UsePdfInteractionOptions = {
  selectionAction: ((selection: PdfSelection, done: () => void) => ReactNode) | undefined;
  ref: ForwardedRef<PdfDocumentHandle>;
  setSizes: Dispatch<SetStateAction<Record<number, Size>>>;
  setHits: Dispatch<SetStateAction<{ page: number; nth: number }[] | null>>;
  selection: (PdfSelection & { x: number; y: number }) | null;
  setSelection: Dispatch<SetStateAction<(PdfSelection & { x: number; y: number }) | null>>;
  scrollRef: RefObject<HTMLDivElement | null>;
  topsRef: RefObject<number[]>;
  goToPage: (p: number) => void;
  goalRef: RefObject<{ page: number; quote: string | null } | null>;
  setFinding: Dispatch<SetStateAction<boolean>>;
  setQuery: Dispatch<SetStateAction<string>>;
};

function usePdfInteraction({
  selectionAction,
  ref,
  setSizes,
  setHits,
  selection,
  setSelection,
  scrollRef,
  topsRef,
  goToPage,
  goalRef,
  setFinding,
  setQuery,
}: UsePdfInteractionOptions) {
  const findRef = useRef<HTMLInputElement>(null);
  const openFind = useCallback((words?: string) => {
    setFinding(true);
    if (words !== undefined) setQuery(words);
    window.setTimeout(() => {
      findRef.current?.focus();
      findRef.current?.select();
    }, 0);
  }, []);
  useImperativeHandle(ref, () => ({ goToPage, find: openFind }), [goToPage, openFind]);
  const stopFinding = () => {
    setFinding(false);
    setHits(null);
    setQuery("");
  };
  const onMarked = useCallback((p: number, kind: "quote" | "hit", top: number, height: number) => {
    const goal = goalRef.current;
    const el = scrollRef.current;
    if (!goal || !el || goal.page !== p || (goal.quote === null) !== (kind === "hit")) return;
    goalRef.current = null;
    const y = topsRef.current[p - 1]! + top;
    const visible = y >= el.scrollTop + 40 && y + height <= el.scrollTop + el.clientHeight - 40;
    if (!visible) el.scrollTop = Math.max(0, y - el.clientHeight * 0.3);
  }, []);
  const onSize = useCallback((p: number, size: Size) => {
    setSizes((all) => {
      const known = all[p] ?? all[1];
      return known && Math.abs(known.width - size.width) < 0.5 && Math.abs(known.height - size.height) < 0.5
        ? all
        : { ...all, [p]: size };
    });
  }, []);
  const readSelection = () => {
    if (!selectionAction) return;
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
    const el = scrollRef.current;
    const node = sel?.anchorNode;
    const holder = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(
      "[data-pdf-page]",
    );
    if (!sel?.rangeCount || !text || !el || !holder || !el.contains(holder)) return setSelection(null);
    const box = sel.getRangeAt(0).getBoundingClientRect();
    const outer = el.getBoundingClientRect();
    setSelection({
      text: text.slice(0, 1000),
      page: Number(holder.dataset.pdfPage),
      x: Math.max(8, Math.min(outer.width - 190, box.left - outer.left)) + el.scrollLeft,
      y: box.bottom - outer.top + el.scrollTop + 6,
    });
  };
  const endSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);
  useEffect(() => {
    if (!selection) return;
    const onChange = () => {
      if (!window.getSelection()?.toString().trim()) setSelection(null);
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [selection]);
  return { findRef, openFind, stopFinding, onMarked, onSize, readSelection, endSelection };
}

type PdfPageControlsProps = {
  current: number;
  count: number;
  zoom: number | null;
  setZoom: Dispatch<SetStateAction<number | null>>;
  scale: number;
  goToPage: (p: number) => void;
  zoomBy: (dir: 1 | -1) => void;
  pageInput: string | null;
  setPageInput: Dispatch<SetStateAction<string | null>>;
};

function PdfPageControls({
  current,
  count,
  zoom,
  setZoom,
  scale,
  goToPage,
  zoomBy,
  pageInput,
  setPageInput,
}: PdfPageControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:gap-1.5">
      <label className="lbl pdf-doc-page inline-flex items-center gap-1.5 whitespace-nowrap max-sm:gap-1">
        <span className="hide-sm">Page</span>
        <input
          className="h-7 w-[46px] max-sm:w-[38px] rounded-md border border-[var(--input)] bg-[var(--card)] px-1.5 text-center font-[inherit] text-[12.5px] text-[var(--text)] box-border"
          inputMode="numeric"
          aria-label="Page"
          value={pageInput ?? String(current)}
          disabled={!count}
          onChange={(e) => {
            setPageInput(e.target.value);
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= 1 && n <= count) goToPage(n);
          }}
          onFocus={(e) => e.target.select()}
          onBlur={() => setPageInput(null)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {count > 0 && (
          <span>
            <span className="max-sm:hidden">of </span>
            <span className="hidden max-sm:inline">/</span>
            {count}
          </span>
        )}
      </label>
      <span className="inline-flex items-center gap-0.5">
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => zoomBy(-1)}
        >
          <Minus size={14} />
        </Button>
        <span className="lbl min-w-[40px] max-sm:min-w-[34px] text-center tabular-nums" aria-label="Zoom">
          {scale ? `${Math.round(scale * 100)}%` : ""}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => zoomBy(1)}
        >
          <Plus size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:hidden"
          aria-label="Fit width"
          title="Fit width"
          aria-pressed={zoom === null}
          onClick={() => setZoom(null)}
        >
          <MoveHorizontal size={14} />
        </Button>
      </span>
    </div>
  );
}

type PdfFindBarProps = {
  tools: ReactNode;
  hits: { page: number; nth: number }[] | null;
  finding: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  hit: number;
  showHit: (all: { page: number; nth: number }[], i: number) => void;
  findRef: RefObject<HTMLInputElement | null>;
  openFind: (words?: string) => void;
  stopFinding: () => void;
};

function PdfFindBar({
  tools,
  hits,
  finding,
  query,
  setQuery,
  hit,
  showHit,
  findRef,
  openFind,
  stopFinding,
}: PdfFindBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:gap-1">
      {finding ? (
        <span
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--input)] bg-[var(--card)] pr-1.5 pl-2.5 text-[var(--muted-text)] focus-within:border-[var(--ring)] [&_button]:grid [&_button]:size-[22px] max-sm:[&_button]:size-7 [&_button]:cursor-pointer [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-inherit [&_button:hover:not(:disabled)]:bg-[var(--hover)] [&_button:hover:not(:disabled)]:text-[var(--text)] [&_button:disabled]:opacity-40"
          role="search"
        >
          <Search size={13} aria-hidden />
          <input
            ref={findRef}
            className="w-[150px] max-sm:w-[110px] border-0 bg-transparent font-[inherit] text-[12.5px] text-[var(--text)] outline-none"
            value={query}
            placeholder="Find in this file…"
            aria-label="Find in this file"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                stopFinding();
              } else if (e.key === "Enter" && hits?.length) {
                e.preventDefault();
                showHit(hits, hit + (e.shiftKey ? -1 : 1));
              }
            }}
          />
          <span className="lbl whitespace-nowrap tabular-nums" role="status">
            {query.trim() && hits ? (hits.length ? `${hit + 1} of ${hits.length}` : "None") : ""}
          </span>
          <button
            type="button"
            aria-label="Previous match"
            disabled={!hits?.length}
            onClick={() => hits && showHit(hits, hit - 1)}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            aria-label="Next match"
            disabled={!hits?.length}
            onClick={() => hits && showHit(hits, hit + 1)}
          >
            <ChevronDown size={14} />
          </button>
          <button type="button" aria-label="Close find" onClick={stopFinding}>
            <X size={14} />
          </button>
        </span>
      ) : (
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Find in this file"
          title="Find in this file"
          onClick={() => openFind()}
        >
          <Search size={14} />
        </Button>
      )}
      {tools}
    </div>
  );
}

type PdfToolbarProps = {
  tools: ReactNode;
  current: number;
  hits: { page: number; nth: number }[] | null;
  count: number;
  zoom: number | null;
  setZoom: Dispatch<SetStateAction<number | null>>;
  scale: number;
  goToPage: (p: number) => void;
  finding: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  showHit: (all: { page: number; nth: number }[], i: number) => void;
  hit: number;
  findRef: RefObject<HTMLInputElement | null>;
  openFind: (words?: string) => void;
  stopFinding: () => void;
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
  finding,
  query,
  setQuery,
  showHit,
  hit,
  findRef,
  openFind,
  stopFinding,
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
      <PdfFindBar
        tools={tools}
        hits={hits}
        finding={finding}
        query={query}
        setQuery={setQuery}
        hit={hit}
        showHit={showHit}
        findRef={findRef}
        openFind={openFind}
        stopFinding={stopFinding}
      />
    </div>
  );
}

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
  finding: boolean;
  query: string;
  hit: number;
  onMarked: (p: number, kind: "quote" | "hit", top: number, height: number) => void;
  onSize: (p: number, size: Size) => void;
  readSelection: () => void;
  endSelection: () => void;
  shown: number[];
  widest: number;
};

function PdfPages({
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
  finding,
  query,
  hit,
  onMarked,
  onSize,
  readSelection,
  endSelection,
  shown,
  widest,
}: PdfPagesProps) {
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
  const { tops, topsRef, placeRef, view, onScroll, goToPage } = usePdfPages({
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
  const { goalRef, finding, setFinding, query, setQuery, showHit, hit } = usePdfSearch({
    url,
    page,
    target,
    quotes,
    callbacks,
    opened,
    textsRef,
    setFound,
    setHits,
    placeRef,
    view,
    goToPage,
  });
  const { findRef, openFind, stopFinding, onMarked, onSize, readSelection, endSelection } = usePdfInteraction(
    {
      selectionAction,
      ref,
      setSizes,
      setHits,
      selection,
      setSelection,
      scrollRef,
      topsRef,
      goToPage,
      goalRef,
      setFinding,
      setQuery,
    },
  );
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
        finding={finding}
        query={query}
        setQuery={setQuery}
        showHit={showHit}
        hit={hit}
        findRef={findRef}
        openFind={openFind}
        stopFinding={stopFinding}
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
        finding={finding}
        query={query}
        hit={hit}
        onMarked={onMarked}
        onSize={onSize}
        readSelection={readSelection}
        endSelection={endSelection}
        shown={shown}
        widest={widest}
      />
    </div>
  );
});

type Mark = {
  left: number;
  top: number;
  width: number;
  height: number;
  kind: "quote" | "active" | "hit" | "hit-now";
};

type UsePageRenderingOptions = {
  opened: Opened;
  page: number;
  scale: number;
  quotes: PdfQuote[];
  query: string;
  nth: number | null;
  onSize: (page: number, size: Size) => void;
  onMarked: (page: number, kind: "quote" | "hit", top: number, height: number) => void;
};

function usePageRendering({
  opened,
  page,
  scale,
  quotes,
  query,
  nth,
  onSize,
  onMarked,
}: UsePageRenderingOptions) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<{ divs: HTMLElement[]; strs: string[]; scale: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    const holder = textRef.current;
    if (!canvas || !holder) return;
    let live = true;
    let draw: RenderTask | null = null;
    const wait = window.setTimeout(async () => {
      try {
        const p = await opened.doc.getPage(page);
        if (!live) return;
        const plain = p.getViewport({ scale: 1 });
        onSize(page, { width: plain.width, height: plain.height });
        const viewport = p.getViewport({ scale });
        const sharp = Math.min(
          window.devicePixelRatio || 1,
          2,
          Math.sqrt(16_000_000 / (viewport.width * viewport.height)),
        );
        const aside = document.createElement("canvas");
        aside.width = Math.round(viewport.width * sharp);
        aside.height = Math.round(viewport.height * sharp);
        draw = p.render({ canvas: aside, viewport: p.getViewport({ scale: scale * sharp }) });
        await draw.promise;
        if (!live) return;
        canvas.width = aside.width;
        canvas.height = aside.height;
        canvas.getContext("2d")?.drawImage(aside, 0, 0);
        const lines = await opened.linesOf(page).catch(() => null);
        if (!live) return;
        const fresh = document.createElement("div");
        fresh.className = "textLayer";
        holder.replaceChildren(fresh);
        if (lines) {
          const divs = layLines(fresh, lines, viewport.width, viewport.height);
          setText({ divs, strs: lines.map((l) => l[0]), scale });
          setFailed(false);
          return;
        }
        const content = await p.getTextContent();
        if (!live) return;
        const layer = new opened.pdfjs.TextLayer({ textContentSource: content, container: fresh, viewport });
        await layer.render();
        if (!live) return;
        setText({ divs: layer.textDivs, strs: layer.textContentItemsStr, scale });
        setFailed(false);
      } catch (e) {
        if (live && (e as Error)?.name !== "RenderingCancelledException") setFailed(true);
      }
    }, 40);
    return () => {
      live = false;
      window.clearTimeout(wait);
      draw?.cancel();
    };
  }, [opened, page, scale, onSize]);
  const quotesKey = JSON.stringify(quotes);
  const boxRef = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || !text || text.scale !== scale) return;
    const origin = box.getBoundingClientRect();
    const boxes = (ranges: TextRange[], kind: Mark["kind"]): Mark[] => {
      const out: Mark[] = [];
      for (const r of ranges) {
        const node = text.divs[r.item]?.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE) continue;
        const range = document.createRange();
        const length = node.textContent?.length ?? 0;
        range.setStart(node, Math.min(r.start, length));
        range.setEnd(node, Math.min(r.end, length));
        for (const b of range.getClientRects()) {
          const last = out[out.length - 1];
          const top = b.top - origin.top;
          const left = b.left - origin.left;
          if (b.width < 0.5) continue;
          if (
            last &&
            Math.abs(last.top - top) < b.height / 2 &&
            left >= last.left &&
            left - (last.left + last.width) < b.height * 1.2
          ) {
            last.width = Math.max(last.width, left + b.width - last.left);
            last.height = Math.max(last.height, b.height);
          } else {
            out.push({ left, top, width: b.width, height: b.height, kind });
          }
        }
      }
      return out;
    };
    const all: Mark[] = [];
    for (const q of quotes) {
      const ranges = findQuoteRanges(text.strs, q.quote);
      const got = boxes(ranges, q.active ? "active" : "quote");
      all.push(...got);
      if (q.active && got[0]) onMarked(page, "quote", got[0].top, got[0].height);
    }
    if (query.trim()) {
      findAll(text.strs, query).forEach((ranges, i) => {
        const got = boxes(ranges, i === nth ? "hit-now" : "hit");
        all.push(...got);
        if (i === nth && got[0]) onMarked(page, "hit", got[0].top, got[0].height);
      });
    }
    setMarks(all);
  }, [text, scale, quotesKey, query, nth, page, onMarked]);
  return { canvasRef, textRef, failed, boxRef, marks };
}

function PdfPageView({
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
