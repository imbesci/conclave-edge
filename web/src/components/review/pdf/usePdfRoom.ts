import { api, authHeaders, type ScannedLine } from "@/lib/api";
import type { Opened, PdfJs, PdfQuote, PdfSelection, Size } from "./pdf-document-types";
import { preloadPdfViewer } from "@/lib/files/viewer-preload";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type RefObject, type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";

export const ASSETS = "/assets/pdf";
export const CANT_OPEN = "This PDF can't be shown here. Download it to read it.";
export function scanReader(spaceId?: string, artifactId?: string): Opened["linesOf"] {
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
export function usePdfRoom({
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
