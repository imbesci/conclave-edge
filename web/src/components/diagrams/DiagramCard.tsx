import { ExternalLink, Shapes } from "lucide-react";
import { useMemo } from "react";

import type { Artifact } from "@/lib/api";
import { navigateToDiagram, type DiagramDocument, type ExcalidrawElementLike } from "@/lib/diagrams";
import { Badge, Button } from "../ui/primitives";

import "./diagrams.css";

/** Fast, zero-dependency, CSP-safe SVG schematic thumbnail rendered directly from Excalidraw elements. */
function MiniDiagramPreview({ elements }: { elements: ExcalidrawElementLike[] }) {
  const active = useMemo(
    () => elements.filter((e) => !e.isDeleted && e.type !== "freedraw"),
    [elements],
  );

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
        const stroke = typeof el.strokeColor === "string" ? el.strokeColor : "#334155";
        const fill =
          typeof el.backgroundColor === "string" && el.backgroundColor !== "transparent"
            ? el.backgroundColor
            : "none";
        const x = Number(el.x || 0);
        const y = Number(el.y || 0);
        const w = Math.max(1, Number(el.width || 0));
        const h = Math.max(1, Number(el.height || 0));
        if (el.type === "frame") {
          return (
            <g key={el.id}>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={8}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
              {typeof el.name === "string" && (
                <text x={x + 8} y={y + 14} fontSize={11} fill="#64748b" fontFamily="system-ui, sans-serif">
                  {el.name.slice(0, 40)}
                </text>
              )}
            </g>
          );
        }
        if (el.type === "rectangle") {
          return (
            <rect
              key={el.id}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={8}
              fill={fill}
              stroke={stroke}
              strokeWidth={2}
            />
          );
        }
        if (el.type === "ellipse") {
          return (
            <ellipse
              key={el.id}
              cx={x + w / 2}
              cy={y + h / 2}
              rx={w / 2}
              ry={h / 2}
              fill={fill}
              stroke={stroke}
              strokeWidth={2}
            />
          );
        }
        if (el.type === "diamond") {
          const pts = `${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`;
          return <polygon key={el.id} points={pts} fill={fill} stroke={stroke} strokeWidth={2} />;
        }
        if (el.type === "arrow" || el.type === "line") {
          const pts = Array.isArray(el.points) ? (el.points as number[][]) : [[0, 0], [w, h]];
          const d = pts
            .map((p, i) => `${i === 0 ? "M" : "L"} ${x + Number(p[0] || 0)} ${y + Number(p[1] || 0)}`)
            .join(" ");
          return (
            <path
              key={el.id}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={2}
              style={{ color: stroke }}
              markerEnd={el.type === "arrow" && el.endArrowhead !== null ? "url(#dg-mini-arrow)" : undefined}
            />
          );
        }
        if (el.type === "text" && typeof el.text === "string") {
          const lines = el.text.split("\n").slice(0, 4);
          const fs = Math.min(18, Math.max(10, Number(el.fontSize || 14)));
          const lineH = fs * 1.22;
          const totalH = lines.length * lineH;
          const startY = y + h / 2 - totalH / 2 + fs * 0.85;
          const centered = el.textAlign === "center" || Boolean(el.containerId);
          return (
            <text
              key={el.id}
              x={centered ? x + w / 2 : x}
              y={startY}
              textAnchor={centered ? "middle" : "start"}
              fontSize={fs}
              fill={stroke}
              fontFamily="system-ui, sans-serif"
            >
              {lines.map((line, idx) => (
                <tspan key={idx} x={centered ? x + w / 2 : x} dy={idx === 0 ? 0 : lineH}>
                  {line.slice(0, 44)}
                </tspan>
              ))}
            </text>
          );
        }
        return null;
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

  // L5: Artifact lists strip `inline_content` for diagrams; render from compact `meta.preview` first!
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
    <div className="dg-chat-card" data-testid="diagram-chat-card">
      <div className="dg-chat-card-head">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 9, minWidth: 0, flex: "1 1 220px" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 28,
              height: 28,
              borderRadius: 8,
              background: "var(--accent-bg)",
              color: "var(--brand-accent)",
              border: "1px solid var(--accent-line)",
              flex: "none",
              marginTop: 1,
            }}
          >
            <Shapes size={14} aria-hidden />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 14, overflowWrap: "anywhere" }}>
                {artifact.title || artifact.name}
              </strong>
              {artifact.version ? (
                <Badge variant="outline" className="shrink-0 whitespace-nowrap">{`v${artifact.version}`}</Badge>
              ) : null}
              {nodeCount !== null && (
                <span className="lbl" style={{ fontSize: 11.5 }}>
                  {nodeCount} shape{nodeCount === 1 ? "" : "s"}
                  {edgeCount ? ` · ${edgeCount} link${edgeCount === 1 ? "" : "s"}` : ""}
                </span>
              )}
            </div>
            {description && (
              <div className="lbl" style={{ marginTop: 2, lineHeight: 1.4 }}>
                {description.length > 140 ? `${description.slice(0, 140)}…` : description}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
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
          className="dg-chat-preview"
          onClick={() => navigateToDiagram(artifact.artifact_id)}
          title="Click to open interactive collaborative canvas"
        >
          <MiniDiagramPreview elements={elements} />
        </div>
      )}
    </div>
  );
}
