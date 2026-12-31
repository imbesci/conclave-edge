import type { LineageGraph } from "@/lib/api";
import { type Node, type Edge, Position, MarkerType } from "@xyflow/react";
import {
  Bot,
  Cpu,
  FileOutput,
  FileSearch,
  Layers,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";

export const KIND_ICON: Record<string, ReactNode> = {
  space: <Layers size={11} />,
  source: <FileSearch size={11} />,
  task: <Bot size={11} />,
  sandbox_session: <Terminal size={11} />,
  sandbox: <Cpu size={11} />,
  artifact: <FileOutput size={11} />,
  approval: <ShieldCheck size={11} />,
  release: <Sparkles size={11} />,
  message: <MessageSquare size={11} />,
};
export const KIND_ACCENT: Record<string, string> = {
  space: "#6366f1",
  source: "#059669",
  task: "#2563eb",
  sandbox_session: "#0d9488",
  sandbox: "#64748b",
  artifact: "#0891b2",
  approval: "#d97706",
  release: "#7c3aed",
  message: "#18181b",
};
function buildLineageNodes(
  isDark: boolean,
  selectedNodeId: string | null,
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[],
) {
  const colGap = 245;
  const rowGap = 86;
  const nodes: Node[] = [];
  let colIdx = 0;

  for (const group of grouped) {
    group.nodes.forEach((n, rowIdx) => {
      const accent = KIND_ACCENT[n.kind] ?? "#2563eb";
      const sub = n["label"]
        ? `all=${n["label"].all_of.join(",") || "∅"}`
        : n["requested_by"]
          ? `by ${n["requested_by"]}`
          : n["approver"]
            ? `approver: ${n["approver"]}`
            : (n["session_id"] ?? n["sandbox_id"] ?? n.kind);
      nodes.push({
        id: n.id,
        position: { x: 24 + colIdx * colGap, y: 24 + rowIdx * rowGap },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          label: (
            <div style={{ textAlign: "left", lineHeight: 1.35 }}>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 9.5,
                  fontWeight: 700,
                  color: accent,
                  marginBottom: 3,
                }}
              >
                {KIND_ICON[n.kind]}
                <span>{group.label}</span>
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 178,
                }}
              >
                {n.title}
              </div>
              <div
                style={{
                  fontSize: 10.5,
                  opacity: 0.72,
                  fontFamily: "var(--font-mono)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 178,
                  marginTop: 1,
                }}
              >
                {sub}
              </div>
            </div>
          ),
        },
        style: {
          width: 212,
          padding: "9px 11px",
          borderRadius: 12,
          border: `1px solid ${selectedNodeId === n.id ? accent : isDark ? "#2c2c34" : "#d4d4d8"}`,
          borderLeft: `3px solid ${accent}`,
          background: isDark
            ? "linear-gradient(180deg, #17171c 0%, #121216 100%)"
            : "linear-gradient(180deg, #ffffff 0%, #f8f9fb 100%)",
          color: isDark ? "#fafafa" : "#09090b",
          boxShadow:
            selectedNodeId === n.id
              ? `0 0 0 3px ${accent}33, 0 8px 20px -6px ${accent}44`
              : isDark
                ? "0 4px 12px -4px rgba(0,0,0,0.6)"
                : "0 2px 8px -2px rgba(9,9,11,0.08)",
          transition: "box-shadow 180ms ease, border-color 180ms ease",
        },
      });
    });
    colIdx++;
  }
  return nodes;
}

export function useLineageFlow(
  isDark: boolean,
  graph: LineageGraph | undefined,
  selectedNodeId: string | null,
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[],
) {
  const flowData = useMemo<{ nodes: Node[]; edges: Edge[] }>(() => {
    if (!graph) return { nodes: [], edges: [] };
    const nodes = buildLineageNodes(isDark, selectedNodeId, grouped);

    const edges: Edge[] = graph.edges.map((e, i) => {
      const isLiveEdge = e.relation === "produced" || e.relation === "released";
      return {
        id: `e-${i}-${e.from}-${e.to}`,
        source: e.from,
        target: e.to,
        label: e.relation,
        animated: isLiveEdge,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: isLiveEdge ? (isDark ? "#60a5fa" : "#2563eb") : "#71717a",
        },
        style: {
          stroke: isLiveEdge ? (isDark ? "#60a5fa" : "#2563eb") : isDark ? "#52525b" : "#71717a",
          strokeWidth: isLiveEdge ? 2 : 1.5,
        },
        labelStyle: { fontSize: 10, fill: isDark ? "#e4e4e7" : "#3f3f46", fontWeight: 500 },
        labelBgStyle: {
          fill: isDark ? "#18181b" : "#fafafa",
          fillOpacity: 0.92,
          rx: 4,
          ry: 4,
        },
      };
    });

    return { nodes, edges };
  }, [graph, grouped, isDark, selectedNodeId]);
  const selectedNode = useMemo(
    () => (selectedNodeId ? graph?.nodes.find((n) => n.id === selectedNodeId) : undefined),
    [graph, selectedNodeId],
  );
  return { flowData, selectedNode };
}
