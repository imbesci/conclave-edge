import type { FlowNode, FlowGroup, FlowEdge } from "./mermaid-diagram-types";

export function buildEdges(
  dir: "LR" | "TD",
  rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[],
  nodeById: Map<string, FlowNode>,
  groupById: Map<string, FlowGroup>,
) {
  const edges: FlowEdge[] = rawEdges
    .map((e) => {
      const a = nodeById.get(e.from) ?? groupById.get(e.from);
      const b = nodeById.get(e.to) ?? groupById.get(e.to);
      if (!a || !b || e.from === e.to) return null;
      if (dir === "LR") {
        if (Math.abs(a.x - b.x) < 16) {
          const top = a.y <= b.y ? a : b;
          const bot = a.y <= b.y ? b : a;
          const x1 = top.x + top.w / 2;
          const y1 = top.y + top.h;
          const x2 = bot.x + bot.w / 2;
          const y2 = bot.y;
          return {
            ...e,
            path: `M ${x1} ${y1} L ${x2} ${y2}`,
            lx: (x1 + x2) / 2 + 8,
            ly: (y1 + y2) / 2,
          };
        }
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x;
        const y2 = b.y + b.h / 2;
        const cx = (x1 + x2) / 2;
        return {
          ...e,
          path: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
          lx: cx,
          ly: (y1 + y2) / 2 - 6,
        };
      }
      if (Math.abs(a.y - b.y) < 16) {
        const left = a.x <= b.x ? a : b;
        const right = a.x <= b.x ? b : a;
        const x1 = left.x + left.w;
        const y1 = left.y + left.h / 2;
        const x2 = right.x;
        const y2 = right.y + right.h / 2;
        return { ...e, path: `M ${x1} ${y1} L ${x2} ${y2}`, lx: (x1 + x2) / 2, ly: (y1 + y2) / 2 - 6 };
      }
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const cy = (y1 + y2) / 2;
      return {
        ...e,
        path: `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`,
        lx: (x1 + x2) / 2,
        ly: cy - 4,
      };
    })
    .filter((x): x is FlowEdge => Boolean(x));
  return edges;
}
