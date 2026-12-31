import { Code2, GitFork } from "lucide-react";
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { triggerBlobDownload } from "@/lib/diagrams/diagrams-api";
import type { ParsedMermaid } from "./mermaid-diagram-types";
import { parseMermaidInner } from "./parse-mermaid-inner";
import { FlowchartStage } from "./FlowchartStage";
import { PieChartStage } from "./PieChartStage";

const MAX_MERMAID_CHARS = 50_000;
function parseMermaid(rawCode: string): ParsedMermaid {
  const source = (rawCode || "").trim();
  if (!source) return { kind: "raw", source: "" };
  if (source.length > MAX_MERMAID_CHARS) {
    return { kind: "raw", source, reason: "Diagram exceeds 50 KB render limit." };
  }
  try {
    return parseMermaidInner(source);
  } catch {
    return { kind: "raw", source };
  }
}

export type MermaidDiagramHandle = {
  exportSvgString: () => string;
  exportPngBlob: () => Promise<Blob>;
  exportJpegBlob: () => Promise<Blob>;
};

const SVG_CSS_VAR_FALLBACKS: Record<string, string> = {
  "--bg": "#ffffff",
  "--card": "#ffffff",
  "--text": "#0f172a",
  "--muted-text": "#64748b",
  "--line-strong": "#cbd5e1",
  "--brand-accent": "#2563eb",
};

function buildStandaloneSvg(
  svg: SVGSVGElement,
  includeBackground: boolean,
): { xml: string; width: number; height: number } {
  const cs = typeof window !== "undefined" ? window.getComputedStyle(svg) : null;
  const resolved: Record<string, string> = {};
  for (const [k, fallback] of Object.entries(SVG_CSS_VAR_FALLBACKS)) {
    const v = cs?.getPropertyValue(k).trim();
    resolved[k] = v || fallback;
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  const fontFamily = cs?.fontFamily?.trim() || 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  clone.setAttribute("font-family", fontFamily);
  const width = Number(svg.getAttribute("width")) || svg.viewBox?.baseVal?.width || 800;
  const height = Number(svg.getAttribute("height")) || svg.viewBox?.baseVal?.height || 400;
  if (includeBackground) {
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("width", String(width));
    bgRect.setAttribute("height", String(height));
    bgRect.setAttribute("fill", resolved["--bg"] || "#ffffff");
    clone.insertBefore(bgRect, clone.firstChild);
  }
  let xml = new XMLSerializer().serializeToString(clone);
  xml = xml.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, name: string) => resolved[name] ?? "#64748b");
  return { xml, width, height };
}

async function rasterizeSvgToBlob(svg: SVGSVGElement, mimeType: "image/png" | "image/jpeg"): Promise<Blob> {
  const { xml, width, height } = buildStandaloneSvg(svg, true);
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not render diagram image."));
      el.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas export is unavailable in this browser.");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode diagram image."))),
        mimeType,
        mimeType === "image/jpeg" ? 0.92 : undefined,
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const MermaidDiagram = forwardRef<MermaidDiagramHandle, { code: string; title?: string }>(
  function MermaidDiagram({ code, title }, ref) {
    const parsed = useMemo(() => parseMermaid(code), [code]);
    const fileSlug =
      (title || "diagram")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "diagram";
    const svgRef = useRef<SVGSVGElement>(null);
    useImperativeHandle(
      ref,
      () => ({
        exportSvgString() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return buildStandaloneSvg(svgRef.current, true).xml;
        },
        async exportPngBlob() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return await rasterizeSvgToBlob(svgRef.current, "image/png");
        },
        async exportJpegBlob() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return await rasterizeSvgToBlob(svgRef.current, "image/jpeg");
        },
      }),
      [],
    );
    const exportSvg = () => {
      const svg = svgRef.current;
      if (!svg) return;
      const { xml } = buildStandaloneSvg(svg, true);
      triggerBlobDownload(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), `${fileSlug}.svg`);
    };
    const exportRaster = async (fmt: "png" | "jpeg") => {
      const svg = svgRef.current;
      if (!svg) return;
      try {
        const blob = await rasterizeSvgToBlob(svg, fmt === "jpeg" ? "image/jpeg" : "image/png");
        triggerBlobDownload(blob, `${fileSlug}.${fmt === "jpeg" ? "jpg" : "png"}`);
      } catch (err) {
        toast.error((err as Error).message || `Could not export ${fmt.toUpperCase()}.`);
      }
    };
    const [showSource, setShowSource] = useState(false);
    return (
      <div className="mermaid-card" data-testid="conclave-mermaid">
        <div className="chart-head">
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <GitFork size={14} color="var(--brand-accent)" />
            <b className="chart-title">{title || "Diagram"}</b>
            <span className="chart-kind">{parsed.kind === "raw" ? "mermaid" : parsed.kind}</span>
          </div>
          <div className="chart-actions">
            <button className="btn small" type="button" onClick={() => setShowSource((v) => !v)}>
              <Code2 size={13} />
              {showSource ? "Diagram" : "Source"}
            </button>
            {!showSource && parsed.kind !== "raw" && (
              <>
                <button className="btn small" type="button" onClick={() => void exportRaster("png")}>
                  PNG
                </button>
                <button className="btn small" type="button" onClick={() => void exportRaster("jpeg")}>
                  JPEG
                </button>
                <button className="btn small" type="button" onClick={exportSvg}>
                  SVG
                </button>
              </>
            )}
          </div>
        </div>

        {showSource || parsed.kind === "raw" ? (
          <pre className="sandbox-source" style={{ marginTop: 8 }}>
            <code>{code}</code>
          </pre>
        ) : parsed.kind === "flow" ? (
          <FlowchartStage title={title} parsed={parsed} svgRef={svgRef} />
        ) : (
          <PieChartStage title={title} parsed={parsed} svgRef={svgRef} />
        )}
      </div>
    );
  },
);
