import type { ScannedLine } from "@/lib/api";
import { type TextRange, findQuoteRanges, findAll } from "@/lib/files/pdf-text";
import type { RenderTask } from "pdfjs-dist";
import { useRef, useState, useEffect, useLayoutEffect } from "react";
import type { Opened, PdfQuote, Size } from "./pdf-document-types";

export function layLines(
  into: HTMLElement,
  lines: ScannedLine[],
  width: number,
  height: number,
): HTMLElement[] {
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
function usePageCanvas(
  opened: Opened,
  page: number,
  scale: number,
  onSize: (page: number, size: Size) => void,
) {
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
          Math.sqrt(16000000 / (viewport.width * viewport.height)),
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
  return { canvasRef, textRef, text, failed };
}

export function usePageRendering({
  opened,
  page,
  scale,
  quotes,
  query,
  nth,
  onSize,
  onMarked,
}: UsePageRenderingOptions) {
  const { canvasRef, textRef, text, failed } = usePageCanvas(opened, page, scale, onSize);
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
