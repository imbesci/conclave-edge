import { useEffect, useRef, useState, type ReactNode } from "react";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

async function openPdf(url: string): Promise<PDFDocumentProxy> {
  // Loaded only when somebody marks a region. The worker comes from our own address.
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ url }).promise;
}

/** One page of a PDF as a picture, as wide as there is room for. ``children`` lie over exactly the page, so shares of its
 * width and height mean the same place for everyone. */
export function PdfPage({
  url,
  page,
  onPageCount,
  children,
}: {
  url: string;
  page: number;
  onPageCount?: (n: number) => void;
  children?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    let opened: PDFDocumentProxy | null = null;
    setDoc(null);
    setError("");
    openPdf(url)
      .then((d) => {
        opened = d;
        if (!live) return void d.destroy();
        setDoc(d);
        onPageCount?.(d.numPages);
      })
      .catch(() => live && setError("This page can't be drawn here. You can still comment on the whole page."));
    return () => {
      live = false;
      void opened?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setWidth(Math.min(1400, Math.floor(box.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas || width < 50) return;
    let live = true;
    let task: RenderTask | null = null;
    (async () => {
      const p = await doc.getPage(Math.max(1, Math.min(doc.numPages, page)));
      if (!live) return;
      const plain = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: (width / plain.width) * Math.min(2, window.devicePixelRatio || 1) });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      setRatio(plain.height / plain.width);
      task = p.render({ canvas, viewport });
      await task.promise;
      if (live) setError("");
    })().catch((e: Error) => {
      if (live && e?.name !== "RenderingCancelledException") setError("This page can't be drawn here. You can still comment on the whole page.");
    });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, page, width]);

  return (
    <div ref={boxRef} className="pdf-page-box">
      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}
      {!error && ratio === null && <div className="lbl">Drawing page {page}…</div>}
      <div className="pdf-page" style={{ height: ratio && !error ? width * ratio : 0, width }}>
        <canvas ref={canvasRef} aria-label={`Page ${page}`} />
        {ratio !== null && !error && children}
      </div>
    </div>
  );
}
