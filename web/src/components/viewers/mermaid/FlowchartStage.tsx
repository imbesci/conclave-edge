import type { RefObject } from "react";
import type { FlowGroup, FlowNode, FlowEdge } from "./mermaid-diagram-types";

type FlowchartStageProps = {
  title: string | undefined;
  parsed: {
    kind: "flow";
    dir: "LR" | "TD";
    width: number;
    height: number;
    groups: FlowGroup[];
    nodes: FlowNode[];
    edges: FlowEdge[];
  };
  svgRef: RefObject<SVGSVGElement | null>;
};
export function FlowchartStage({ title, parsed, svgRef }: FlowchartStageProps) {
  return (
    <div className="mermaid-stage">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${parsed.width} ${parsed.height}`}
        width={parsed.width}
        height={parsed.height}
        role="img"
        aria-label={title || "Flow diagram"}
      >
        <defs>
          <marker
            id="mmd-arr"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--muted-text)" />
          </marker>
        </defs>
        {parsed.groups.map((g) => (
          <g key={g.id}>
            <rect
              x={g.x}
              y={g.y}
              width={g.w}
              height={g.h}
              rx={10}
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth={1.2}
              strokeDasharray="6 4"
              opacity={0.7}
            />
            <text x={g.x + 10} y={g.y + 16} fontSize={11} fontWeight={600} fill="var(--muted-text)">
              {g.title}
            </text>
          </g>
        ))}
        {parsed.edges.map((e, idx) => (
          <g key={idx}>
            <path
              d={e.path}
              fill="none"
              stroke="var(--muted-text)"
              strokeWidth={1.6}
              strokeDasharray={e.dashed ? "5 4" : undefined}
              markerEnd={e.undirected ? undefined : "url(#mmd-arr)"}
            />
            {e.label && (
              <text x={e.lx} y={e.ly} textAnchor="middle" fontSize={10.5} fill="var(--muted-text)">
                {e.label}
              </text>
            )}
          </g>
        ))}
        {parsed.nodes.map((n) => {
          const lineH = 16;
          const startY = n.y + n.h / 2 - ((n.lines.length - 1) * lineH) / 2 + 4;
          const hasCustomSurface = Boolean(n.style?.fill && n.style?.color);
          const fill = hasCustomSurface ? n.style!.fill! : "var(--card)";
          const stroke =
            n.style?.stroke || (n.shape === "diamond" ? "var(--brand-accent)" : "var(--line-strong)");
          const primaryText = hasCustomSurface ? n.style!.color! : "var(--text)";
          const secondaryText = hasCustomSurface ? n.style!.color! : "var(--muted-text)";
          return (
            <g key={n.id}>
              {n.shape === "diamond" ? (
                <polygon
                  points={`${n.x + n.w / 2},${n.y - 4} ${n.x + n.w + 4},${n.y + n.h / 2} ${n.x + n.w / 2},${n.y + n.h + 4} ${n.x - 4},${n.y + n.h / 2}`}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1.5}
                />
              ) : (
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={n.shape === "round" ? 22 : n.shape === "db" ? 12 : 8}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1.4}
                />
              )}
              <text x={n.x + n.w / 2} y={startY} textAnchor="middle" fontSize={11.5} fill={primaryText}>
                {n.lines.map((line, idx) => (
                  <tspan
                    key={idx}
                    x={n.x + n.w / 2}
                    dy={idx === 0 ? 0 : lineH}
                    fontWeight={idx === 0 ? 600 : 400}
                    fill={idx === 0 ? primaryText : secondaryText}
                    opacity={hasCustomSurface && idx > 0 ? 0.88 : 1}
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
