/**
 * Lazy viewer preloading & parallel document prefetching.
 *
 * Keeps heavy PDF.js and Extend-HQ Office JS+WASM modules off the initial bundle while letting
 * clicks, hover/focus, and ArtifactDrawer mount fetch metadata, file bytes, JS chunks, and WASM
 * binaries simultaneously instead of serially.
 */
import { prefetchArtifactBytes, prefetchArtifactDetail } from "./api";

declare const __CONCLAVE_BUILD_ID__: string | undefined;

export const BUILD_ASSET_QUERY =
  typeof __CONCLAVE_BUILD_ID__ === "string" && __CONCLAVE_BUILD_ID__
    ? `?v=${__CONCLAVE_BUILD_ID__}`
    : "";

export type PdfJsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
export type OfficeViewerKind = "docx" | "xlsx" | "pptx";

const WASM_PATHS: Record<OfficeViewerKind, string> = {
  docx: `/assets/office-wasm/docx_wasm_bg.wasm${BUILD_ASSET_QUERY}`,
  xlsx: `/assets/office-wasm/duke_sheets_wasm_bg.wasm${BUILD_ASSET_QUERY}`,
  pptx: `/assets/office-wasm/pptx_wasm_bg.wasm${BUILD_ASSET_QUERY}`,
};

let pdfPromise: Promise<PdfJsModule> | null = null;
const officePromises: Partial<Record<OfficeViewerKind, Promise<any>>> = {};
const warmedWasm = new Set<string>();
let pptxCssInjected = false;

export function ensurePptxCssLoaded(): void {
  if (pptxCssInjected || typeof document === "undefined") return;
  pptxCssInjected = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `/assets/office-wasm/pptx/index.css${BUILD_ASSET_QUERY}`;
  document.head.appendChild(link);
}

function warmWasmBinary(url: string): void {
  if (typeof window === "undefined" || typeof fetch !== "function" || warmedWasm.has(url)) return;
  warmedWasm.add(url);
  // Warms the immutable HTTP cache (Brotli-compressed over the wire) in parallel with JS parsing.
  void fetch(url, { credentials: "same-origin" })
    .then((r) => (r.ok ? r.arrayBuffer() : undefined))
    .catch(() => {
      warmedWasm.delete(url);
    });
}

export function preloadPdfViewer(): Promise<PdfJsModule> {
  if (!pdfPromise) {
    pdfPromise = Promise.all([
      import("pdfjs-dist/legacy/build/pdf.mjs"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    });
    pdfPromise.catch(() => {
      pdfPromise = null;
    });
  }
  return pdfPromise;
}

export function preloadOfficeViewer(kind: "docx"): Promise<typeof import("@extend-ai/react-docx/vanilla")>;
export function preloadOfficeViewer(kind: "xlsx"): Promise<typeof import("@extend-ai/react-xlsx/vanilla")>;
export function preloadOfficeViewer(kind: "pptx"): Promise<typeof import("@extend-ai/react-pptx/vanilla")>;
export function preloadOfficeViewer(kind: OfficeViewerKind): Promise<any>;
export function preloadOfficeViewer(kind: OfficeViewerKind): Promise<any> {
  if (!officePromises[kind]) {
    const wasmUrl = WASM_PATHS[kind];
    warmWasmBinary(wasmUrl);
    if (kind === "pptx") ensurePptxCssLoaded();
    const p =
      kind === "docx"
        ? import("@extend-ai/react-docx/vanilla").then((mod) => {
            mod.setWasmSource(wasmUrl);
            return mod;
          })
        : kind === "xlsx"
          ? import("@extend-ai/react-xlsx/vanilla").then((mod) => {
              mod.setWasmSource(wasmUrl);
              return mod;
            })
          : import("@extend-ai/react-pptx/vanilla").then((mod) => {
              mod.setWasmSource(wasmUrl);
              return mod;
            });
    officePromises[kind] = p;
    p.catch(() => {
      delete officePromises[kind];
    });
  }
  return officePromises[kind]!;
}

export function inferModeHint(kind?: string | null, name?: string | null): string {
  const k = (kind || "").toLowerCase();
  const n = (name || "").toLowerCase();
  if (k === "pdf" || n.endsWith(".pdf")) return "pdf";
  if (k === "docx" || n.endsWith(".docx")) return "docx";
  if (k === "xlsx" || n.endsWith(".xlsx")) return "xlsx";
  if (k === "pptx" || n.endsWith(".pptx") || n.endsWith(".potx")) return "pptx";
  if (k === "image" || /\.(png|jpe?g|gif|webp|bmp)$/i.test(n)) return "image";
  return k || "file";
}

export function preloadViewerForMode(mode: string): void {
  if (mode === "pdf") {
    void preloadPdfViewer().catch(() => undefined);
  } else if (mode === "docx" || mode === "xlsx" || mode === "pptx") {
    void preloadOfficeViewer(mode).catch(() => undefined);
  }
}

const MAX_PREFETCH_BYTES = 10 * 1024 * 1024;
const HOVER_INTENT_MS = 160;

/** Kick off detail metadata, viewer JS+WASM, and (for reasonably sized non-streaming formats) file bytes in parallel. */
export function prefetchDocument(
  spaceId: string | undefined,
  artifactId: string | undefined,
  opts?: {
    kind?: string | null;
    name?: string | null;
    sizeBytes?: number | null;
    prefetchBytes?: boolean;
    signal?: AbortSignal;
  },
): void {
  if (!artifactId) return;
  const mode = inferModeHint(opts?.kind, opts?.name);
  preloadViewerForMode(mode);
  if (spaceId) {
    prefetchArtifactDetail(spaceId, artifactId);
  }
  const tooLarge = typeof opts?.sizeBytes === "number" && opts.sizeBytes > MAX_PREFETCH_BYTES;
  // PDFs stream lazily via HTTP Range (206); Office/image files <= 10 MB benefit from parallel byte prefetch.
  if (
    opts?.prefetchBytes !== false &&
    !tooLarge &&
    (mode === "docx" || mode === "xlsx" || mode === "pptx" || mode === "image")
  ) {
    prefetchArtifactBytes(artifactId, opts?.signal);
  }
}

/** Hover/focus intent wrapper: waits ~160ms before downloading WASM/bytes and aborts if the pointer leaves early.
 * Pass ``abortInflight=false`` when cancelling on click so an already-started download is adopted instead of aborted. */
export function schedulePrefetchDocument(
  spaceId: string | undefined,
  artifactId: string | undefined,
  opts?: { kind?: string | null; name?: string | null; sizeBytes?: number | null },
): (abortInflight?: boolean) => void {
  if (!artifactId || typeof window === "undefined") return () => {};
  let ctrl: AbortController | null = null;
  const timer = window.setTimeout(() => {
    ctrl = new AbortController();
    prefetchDocument(spaceId, artifactId, { ...opts, signal: ctrl.signal });
  }, HOVER_INTENT_MS);
  return (abortInflight = true) => {
    window.clearTimeout(timer);
    if (abortInflight) ctrl?.abort();
  };
}
