import type { RefObject } from "react";
import type { SeqActor, SeqMsg } from "./mermaid-diagram-types";

type PieChartStageProps = {
  title: string | undefined;
  parsed: { kind: "sequence"; width: number; height: number; actors: SeqActor[]; messages: SeqMsg[] };
  svgRef: RefObject<SVGSVGElement | null>;
};
export function PieChartStage({ title, parsed, svgRef }: PieChartStageProps) {
  return (
    <div className="mermaid-stage">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${parsed.width} ${parsed.height}`}
        width={parsed.width}
        height={parsed.height}
        role="img"
        aria-label={title || "Sequence diagram"}
      >
        <defs>
          <marker
            id="mmd-seq-arr"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--brand-accent)" />
          </marker>
        </defs>
        {parsed.actors.map((a) => (
          <g key={a.id}>
            <line
              x1={a.x}
              y1={46}
              x2={a.x}
              y2={parsed.height - 16}
              stroke="var(--line-strong)"
              strokeDasharray="4 4"
            />
            <rect
              x={a.x - 62}
              y={12}
              width={124}
              height={32}
              rx={8}
              fill="var(--card)"
              stroke="var(--line-strong)"
            />
            <text x={a.x} y={32} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">
              {a.label}
            </text>
          </g>
        ))}
        {parsed.messages.map((m, idx) => (
          <g key={idx}>
            <line
              x1={m.fromX}
              y1={m.y}
              x2={m.toX}
              y2={m.y}
              stroke="var(--brand-accent)"
              strokeWidth={1.6}
              strokeDasharray={m.dashed ? "5 4" : undefined}
              markerEnd="url(#mmd-seq-arr)"
            />
            <text x={(m.fromX + m.toX) / 2} y={m.y - 7} textAnchor="middle" fontSize={11} fill="var(--text)">
              {m.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
