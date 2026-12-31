import type {
  ParsedFlowNode,
  ParsedFlowEdge,
  FlowGroup,
  FlowNode,
  NodeStyle,
  ParsedMermaid,
} from "./mermaid-diagram-types";
import { buildEdges } from "./build-edges";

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
  nodeMap: Map<string, ParsedFlowNode>;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: ParsedFlowEdge[];
  byRank: Map<number, string[]>;
};
type PositionNodesOptions = {
  dir: "LR" | "TD";
  nodeMap: Map<string, ParsedFlowNode>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: ParsedFlowEdge[];
  dims: Map<string, { w: number; h: number; lines: string[] }>;
  resolveStyle: (id: string) => NodeStyle | undefined;
  sortedRanks: [number, string[]][];
  nodes: FlowNode[];
};

type PlacedNodes = { nodeById: Map<string, FlowNode>; maxX: number; maxY: number };

function placeNode(
  { nodeMap, dims, resolveStyle, nodes }: PositionNodesOptions,
  placed: PlacedNodes,
  id: string,
  at: { rank: number; lane: number; x: number; y: number },
): FlowNode {
  const meta = nodeMap.get(id)!;
  const d = dims.get(id)!;
  const style = resolveStyle(id);
  const node: FlowNode = {
    ...meta,
    ...(style ? { style } : {}),
    lines: d.lines,
    rank: at.rank,
    lane: at.lane,
    x: at.x,
    y: at.y,
    w: d.w,
    h: d.h,
  };
  nodes.push(node);
  placed.nodeById.set(id, node);
  placed.maxX = Math.max(placed.maxX, node.x + node.w);
  placed.maxY = Math.max(placed.maxY, node.y + node.h);
  return node;
}

function placeInColumns(options: PositionNodesOptions, placed: PlacedNodes) {
  const { nodeMap, dims, sortedRanks } = options;
  let x = 36;
  for (const [rank, ids] of sortedRanks) {
    const colW = Math.max(...ids.map((id) => dims.get(id)!.w), 176);
    let y = 48;
    let prevGroup: string | undefined;
    ids.forEach((id, lane) => {
      const { groupId } = nodeMap.get(id)!;
      if (lane > 0 && groupId !== prevGroup) y += 38;
      const node = placeNode(options, placed, id, { rank, lane, x, y });
      prevGroup = groupId;
      y += node.h + 22;
    });
    x += colW + 84;
  }
}

function placeInRows(options: PositionNodesOptions, placed: PlacedNodes) {
  const { nodeMap, dims, sortedRanks } = options;
  let y = 48;
  for (const [rank, ids] of sortedRanks) {
    const rowH = Math.max(...ids.map((id) => dims.get(id)!.h), 48);
    let x = 36;
    let prevGroup: string | undefined;
    ids.forEach((id, lane) => {
      const { groupId } = nodeMap.get(id)!;
      if (lane > 0 && groupId !== prevGroup) x += 36;
      const node = placeNode(options, placed, id, { rank, lane, x, y });
      prevGroup = groupId;
      x += node.w + 28;
    });
    y += rowH + 68;
  }
}

function frameGroups({ groupTitles, groupOrder, nodes }: PositionNodesOptions, placed: PlacedNodes) {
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
    placed.maxX = Math.max(placed.maxX, gx2);
    placed.maxY = Math.max(placed.maxY, gy2);
  }
  return { groups, groupById };
}

function positionNodes(options: PositionNodesOptions) {
  const { dir, rawEdges } = options;
  const placed: PlacedNodes = { nodeById: new Map(), maxX: 0, maxY: 0 };
  if (dir === "LR") placeInColumns(options, placed);
  else placeInRows(options, placed);
  const { groups, groupById } = frameGroups(options, placed);
  const edges = buildEdges(dir, rawEdges, placed.nodeById, groupById);
  return { maxX: placed.maxX, maxY: placed.maxY, groups, edges };
}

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
  const { maxX, maxY, groups, edges } = positionNodes({
    dir,
    nodeMap,
    groupTitles,
    groupOrder,
    rawEdges,
    dims,
    resolveStyle,
    sortedRanks,
    nodes,
  });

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
