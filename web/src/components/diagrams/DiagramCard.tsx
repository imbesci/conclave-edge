import { AlertTriangle, ExternalLink, Shapes } from "lucide-react";
import { useMemo } from "react";

import type { Artifact } from "@/lib/api";
import {
  navigateToDiagram,
  type DiagramDocument,
  type DiagramLiveStatus,
  type DiagramVersionConflict,
  type ExcalidrawElementLike,
} from "@/lib/diagrams";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

export const DG_MODAL_BACKDROP =
  "fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4 max-[740px]:p-3";
export const DG_MODAL_BOX =
  "flex w-full max-w-[560px] max-h-[90dvh] flex-col gap-3.5 overflow-y-auto rounded-[14px] border border-[var(--line-strong)] bg-[var(--popover,var(--card))] p-[18px_20px] max-[740px]:p-4 text-[var(--text)] shadow-[var(--shadow-float)]";
export const DG_BANNER_CLS =
  "flex flex-wrap items-center justify-between gap-2.5 border-b border-amber-600/35 bg-amber-600/12 px-3.5 py-[9px] text-[12.5px]";

const LIVE_DOT_CLS: Record<DiagramLiveStatus, string> = {
  connected: "bg-[#16a34a]",
  reconnecting: "bg-[#d97706]",
  paused: "bg-[#d97706]",
  revoked: "bg-[#dc2626]",
  expired: "bg-[#dc2626]",
  offline: "bg-[#64748b]",
  connecting: "bg-[#94a3b8]",
};

export function liveStatusLabel(isLatest: boolean, status: DiagramLiveStatus, compact = false): string {
  if (!isLatest) return "Historical (read-only)";
  switch (status) {
    case "connected": return "Live sync";
    case "reconnecting": return compact ? "Syncing…" : "Reconnecting…";
    case "expired": return "Session expired";
    case "paused": return "Live sync paused";
    case "revoked": return "Access ended";
    case "offline": return "Read-only";
    default: return compact ? "Syncing…" : "Connecting…";
  }
}

export function LiveStatusPill({
  isLatest,
  status,
  compact = false,
  hideLabelOnMobile = false,
}: {
  isLatest: boolean;
  status: DiagramLiveStatus;
  compact?: boolean;
  hideLabelOnMobile?: boolean;
}) {
  const label = liveStatusLabel(isLatest, status, compact);
  const dot = LIVE_DOT_CLS[isLatest ? status : "offline"] ?? "bg-[#94a3b8]";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[5px] rounded-full border border-[var(--line)] bg-[var(--bg)] px-2 py-0.5 text-[11.5px] text-[var(--muted-text)]",
        hideLabelOnMobile && "max-[740px]:px-1.5 max-[740px]:py-1 max-[740px]:shrink-0",
      )}
      title={`Live sync: ${label}`}
    >
      <span className={cn("size-[7px] rounded-full", dot)} />
      <span className={cn(hideLabelOnMobile && "max-[740px]:hidden")}>{label}</span>
    </span>
  );
}

export function DiagramConflictBanner({
  conflict,
  saving,
  onOpenVersion,
  onSaveOverwrite,
}: {
  conflict: DiagramVersionConflict;
  saving: boolean;
  onOpenVersion: (diagramId: string) => void;
  onSaveOverwrite: () => void;
}) {
  return (
    <div className={DG_BANNER_CLS} role="alert">
      <div className="flex items-center gap-2">
        <AlertTriangle size={15} />
        <span>{conflict.message}</span>
      </div>
      <div className="flex items-center gap-2">
        {conflict.diagram_id && conflict.version && (
          <Button size="sm" variant="outline" onClick={() => onOpenVersion(conflict.diagram_id!)}>
            <ExternalLink size={12} />
            Open v{conflict.version}
          </Button>
        )}
        {!conflict.opaque && conflict.version && (
          <Button size="sm" variant="accent" onClick={onSaveOverwrite} disabled={saving}>
            Save mine as v{conflict.version + 1}
          </Button>
        )}
      </div>
    </div>
  );
}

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
    <div className="mt-2 max-w-[580px] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)]" data-testid="diagram-chat-card">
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
                <Badge variant="outline" className="shrink-0 whitespace-nowrap">{`v${artifact.version}`}</Badge>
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
