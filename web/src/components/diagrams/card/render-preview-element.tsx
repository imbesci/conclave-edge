import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";

type RenderSketchShapeOptions = {
  el: ExcalidrawElementLike;
  stroke: string;
  fill: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

function renderSketchShape({ el, stroke, fill, x, y, w, h }: RenderSketchShapeOptions) {
  if (el.type === "rectangle") {
    return (
      <rect key={el.id} x={x} y={y} width={w} height={h} rx={8} fill={fill} stroke={stroke} strokeWidth={2} />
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
    const pts = Array.isArray(el.points)
      ? (el.points as number[][])
      : [
          [0, 0],
          [w, h],
        ];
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
}

export function renderPreviewElement(el: ExcalidrawElementLike) {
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
  return renderSketchShape({ el, stroke, fill, x, y, w, h });
}
