import { buildEdges } from "./build-edges";
import type { FlowGroup, FlowNode, NodeStyle, ParsedMermaid } from "./mermaid-diagram-types";

export function splitLabelLines(label: string, maxCharsPerLine = 44): string[] {
  const rawLines = label
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const wrapped: string[] = [];
  for (const line of rawLines) {
    if (line.length <= maxCharsPerLine) {
      wrapped.push(line);
      continue;
    }
    let rest = line;
    while (rest.length > maxCharsPerLine) {
      let cut = rest.lastIndexOf(" ", maxCharsPerLine);
      if (cut < Math.floor(maxCharsPerLine * 0.45)) cut = maxCharsPerLine;
      wrapped.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) wrapped.push(rest);
  }
  return wrapped;
}
export type PlaceFlowNodesOptions = {
  dir: "LR" | "TD";
  nodeMap: Map<
    string,
    { id: string; label: string; shape: FlowNode["shape"]; groupId?: string; className?: string }
  >;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[];
  byRank: Map<number, string[]>;
};
export function placeFlowNodes({
  dir,
  nodeMap,
  classDefs,
  nodeClassAssignments,
  directNodeStyles,
  groupTitles,
  groupOrder,
  rawEdges,
  byRank,
}: PlaceFlowNodesOptions): ParsedMermaid {
  const dims = new Map<string, { w: number; h: number; lines: string[] }>();
  for (const [id, meta] of nodeMap.entries()) {
    const lblLines = splitLabelLines(meta.label);
    const safeLines = lblLines.length > 0 ? lblLines : [id];
    const maxChars = Math.max(...safeLines.map((l) => l.length), 6);
    const w = Math.max(176, Math.min(360, Math.round(maxChars * 6.9 + 30)));
    const h = Math.max(44, safeLines.length * 16 + 22);
    dims.set(id, { w, h, lines: safeLines });
  }

  const resolveStyle = (id: string): NodeStyle | undefined => {
    const cls = nodeClassAssignments.get(id);
    const fromClass = cls ? classDefs.get(cls) : undefined;
    const direct = directNodeStyles.get(id);
    if (!fromClass && !direct) return undefined;
    return { ...fromClass, ...direct };
  };

  const sortedRanks = [...byRank.entries()].sort((a, b) => a[0] - b[0]);
  const nodes: FlowNode[] = [];
  const nodeById = new Map<string, FlowNode>();
  let maxX = 0;
  let maxY = 0;

  if (dir === "LR") {
    let xCursor = 36;
    for (const [rank, ids] of sortedRanks) {
      const colW = Math.max(...ids.map((id) => dims.get(id)!.w), 176);
      let yCursor = 48;
      let prevGroup: string | undefined;
      ids.forEach((id, lane) => {
        const meta = nodeMap.get(id)!;
        const d = dims.get(id)!;
        if (lane > 0 && meta.groupId !== prevGroup) {
          yCursor += 38;
        }
        const style = resolveStyle(id);
        const node: FlowNode = {
          ...meta,
          ...(style ? { style } : {}),
          lines: d.lines,
          rank,
          lane,
          x: xCursor,
          y: yCursor,
          w: d.w,
          h: d.h,
        };
        nodes.push(node);
        nodeById.set(id, node);
        prevGroup = meta.groupId;
        yCursor += d.h + 22;
        maxX = Math.max(maxX, node.x + node.w);
        maxY = Math.max(maxY, node.y + node.h);
      });
      xCursor += colW + 84;
    }
  } else {
    let yCursor = 48;
    for (const [rank, ids] of sortedRanks) {
      const rowH = Math.max(...ids.map((id) => dims.get(id)!.h), 48);
      let xCursor = 36;
      let prevGroup: string | undefined;
      ids.forEach((id, lane) => {
        const meta = nodeMap.get(id)!;
        const d = dims.get(id)!;
        if (lane > 0 && meta.groupId !== prevGroup) {
          xCursor += 36;
        }
        const style = resolveStyle(id);
        const node: FlowNode = {
          ...meta,
          ...(style ? { style } : {}),
          lines: d.lines,
          rank,
          lane,
          x: xCursor,
          y: yCursor,
          w: d.w,
          h: d.h,
        };
        nodes.push(node);
        nodeById.set(id, node);
        prevGroup = meta.groupId;
        xCursor += d.w + 28;
        maxX = Math.max(maxX, node.x + node.w);
        maxY = Math.max(maxY, node.y + node.h);
      });
      yCursor += rowH + 68;
    }
  }

  const groups: FlowGroup[] = [];
  const groupById = new Map<string, FlowGroup>();
  for (const gid of groupOrder) {
    const gNodes = nodes.filter((n) => n.groupId === gid);
    if (!gNodes.length) continue;
    const gx1 = Math.min(...gNodes.map((n) => n.x)) - 14;
    const gy1 = Math.min(...gNodes.map((n) => n.y)) - 28;
    const gx2 = Math.max(...gNodes.map((n) => n.x + n.w)) + 14;
    const gy2 = Math.max(...gNodes.map((n) => n.y + n.h)) + 14;
    const grp: FlowGroup = {
      id: gid,
      title: groupTitles.get(gid) || gid,
      x: gx1,
      y: gy1,
      w: gx2 - gx1,
      h: gy2 - gy1,
    };
    groups.push(grp);
    groupById.set(gid, grp);
    maxX = Math.max(maxX, gx2);
    maxY = Math.max(maxY, gy2);
  }

  const edges = buildEdges(dir, rawEdges, nodeById, groupById);

  return {
    kind: "flow",
    dir,
    width: Math.max(360, maxX + 36),
    height: Math.max(160, maxY + 36),
    groups,
    nodes,
    edges,
  };
}
