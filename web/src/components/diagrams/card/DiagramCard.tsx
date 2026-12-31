import { ExternalLink, Shapes } from "lucide-react";
import { useMemo } from "react";

import type { Artifact } from "@/lib/api";
import { navigateToDiagram } from "@/lib/diagrams/diagrams-api";
import { type DiagramDocument, type ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { renderPreviewElement } from "./render-preview-element";

function MiniDiagramPreview({ elements }: { elements: ExcalidrawElementLike[] }) {
  const active = useMemo(() => elements.filter((e) => !e.isDeleted && e.type !== "freedraw"), [elements]);

  const bounds = useMemo(() => {
    if (active.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of active) {
      const x = Number(el.x || 0);
      const y = Number(el.y || 0);
      const w = Math.abs(Number(el.width || 0));
      const h = Math.abs(Number(el.height || 0));
      if (el.type === "arrow" || el.type === "line") {
        const pts = Array.isArray(el.points) ? (el.points as number[][]) : [[0, 0]];
        for (const p of pts) {
          const px = x + Number(p[0] || 0);
          const py = y + Number(p[1] || 0);
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
      } else {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + w);
        maxY = Math.max(maxY, y + h);
      }
    }
    if (!Number.isFinite(minX)) return null;
    const pad = 28;
    const width = Math.max(120, maxX - minX + pad * 2);
    const height = Math.max(80, maxY - minY + pad * 2);
    return { x: minX - pad, y: minY - pad, width, height };
  }, [active]);

  if (!bounds) return null;

  return (
    <svg
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Diagram preview"
    >
      <defs>
        <marker
          id="dg-mini-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
        </marker>
      </defs>
      {active.map((el) => {
        return renderPreviewElement(el);
      })}
    </svg>
  );
}

export function DiagramChatCard({
  artifact,
  onInspectDetails,
}: {
  artifact: Artifact;
  onInspectDetails?: (artifactId: string) => void;
}) {
  const description = typeof artifact.meta?.description === "string" ? artifact.meta.description : "";
  const nodeCount = typeof artifact.meta?.node_count === "number" ? artifact.meta.node_count : null;
  const edgeCount = typeof artifact.meta?.edge_count === "number" ? artifact.meta.edge_count : null;

  const elements = useMemo<ExcalidrawElementLike[]>(() => {
    const preview = artifact.meta?.preview;
    if (Array.isArray(preview) && preview.length > 0) {
      return preview as ExcalidrawElementLike[];
    }
    if (!artifact.inline_content) return [];
    try {
      const parsed = JSON.parse(artifact.inline_content) as Partial<DiagramDocument>;
      return Array.isArray(parsed.elements) ? parsed.elements : [];
    } catch {
      return [];
    }
  }, [artifact.meta, artifact.inline_content]);

  return (
    <div
      className="mt-2 max-w-[580px] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)]"
      data-testid="diagram-chat-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5 px-[13px] py-[11px]">
        <div className="flex min-w-0 flex-[1_1_220px] items-start gap-[9px]">
          <span className="mt-px inline-flex size-7 flex-none items-center justify-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--brand-accent)]">
            <Shapes size={14} aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="text-[14px] [overflow-wrap:anywhere]">
                {artifact.title || artifact.name}
              </strong>
              {artifact.version ? (
                <Badge
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                >{`v${artifact.version}`}</Badge>
              ) : null}
              {nodeCount !== null && (
                <span className="lbl text-[11.5px]">
                  {nodeCount} shape{nodeCount === 1 ? "" : "s"}
                  {edgeCount ? ` · ${edgeCount} link${edgeCount === 1 ? "" : "s"}` : ""}
                </span>
              )}
            </div>
            {description && (
              <div className="lbl mt-0.5 leading-[1.4]">
                {description.length > 140 ? `${description.slice(0, 140)}…` : description}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onInspectDetails && (
            <Button size="sm" variant="ghost" onClick={() => onInspectDetails(artifact.artifact_id)}>
              Split view
            </Button>
          )}
          <Button size="sm" variant="accent" onClick={() => navigateToDiagram(artifact.artifact_id)}>
            <ExternalLink size={12} />
            Open canvas
          </Button>
        </div>
      </div>

      {elements.length > 0 && (
        <div
          className="cursor-pointer border-t border-[var(--line)] bg-[var(--bg)] px-3 py-2.5 [&_svg]:block [&_svg]:w-full [&_svg]:max-h-[190px]"
          onClick={() => navigateToDiagram(artifact.artifact_id)}
          title="Click to open interactive collaborative canvas"
        >
          <MiniDiagramPreview elements={elements} />
        </div>
      )}
    </div>
  );
}
