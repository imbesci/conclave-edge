import "@xyflow/react/dist/style.css";
import { Background, Controls, MarkerType, Position, ReactFlow, type Edge, type Node } from "@xyflow/react";
import {
  Bot,
  Cpu,
  FileOutput,
  FileSearch,
  GitFork,
  Layers,
  List,
  MessageSquare,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState, type ReactNode } from "react";

import { SegmentedControl } from "@/components/affectui/segmented-control";
import { ThinkingState } from "@/components/affectui/thinking-state";
import { api, type LineageGraph } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { Badge, Button } from "../ui/primitives";

const KIND_ICON: Record<string, ReactNode> = {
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

const ORDER = [
  "space",
  "source",
  "task",
  "sandbox_session",
  "sandbox",
  "artifact",
  "approval",
  "release",
  "message",
];
const LABELS: Record<string, string> = {
  space: "Space & epoch",
  source: "Source records",
  task: "Agent tasks",
  sandbox_session: "Python sessions",
  sandbox: "Sandboxes",
  artifact: "Exported artifacts",
  approval: "Approvals & actions",
  release: "Compliance release",
  message: "Delivered messages",
};

const KIND_ACCENT: Record<string, string> = {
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

type LineageModalProps = {
  messageId?: string;
  artifactId?: string;
  taskId?: string;
  onClose: () => void;
};

type UseLineageGraphOptions = {
  messageId: string | undefined;
  artifactId: string | undefined;
  taskId: string | undefined;
  onClose: () => void;
  isDark: boolean;
  graph: LineageGraph | undefined;
  setGraph: Dispatch<SetStateAction<LineageGraph | undefined>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
};

function useLineageFlow(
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

function useLineageGraph({
  messageId,
  artifactId,
  taskId,
  onClose,
  isDark,
  graph,
  setGraph,
  setError,
}: UseLineageGraphOptions) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  useEffect(() => {
    if (!messageId && !artifactId && !taskId) return;
    let cancelled = false;
    setGraph(undefined);
    setError(undefined);
    setSelectedNodeId(null);
    void api
      .lineage({ message_id: messageId, artifact_id: artifactId, task_id: taskId })
      .then((res) => {
        if (!cancelled) setGraph(res);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [messageId, artifactId, taskId]);
  const grouped = useMemo(() => {
    if (!graph) return [];
    return ORDER.map((kind) => ({
      kind,
      label: LABELS[kind] ?? kind,
      nodes: graph.nodes.filter((n) => n.kind === kind),
    })).filter((x) => x.nodes.length > 0);
  }, [graph]);
  const { flowData, selectedNode } = useLineageFlow(isDark, graph, selectedNodeId, grouped);
  return { setSelectedNodeId, grouped, flowData, selectedNode };
}

type LineagePanelProps = {
  onClose: () => void;
  isDark: boolean;
  graph: LineageGraph | undefined;
  error: string | undefined;
  mode: "list" | "graph";
  setMode: Dispatch<SetStateAction<"list" | "graph">>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[];
  flowData: { nodes: Node[]; edges: Edge[] };
  selectedNode: { [k: string]: any; id: string; kind: string; title: string } | undefined;
};

type LineageGraphViewProps = {
  isDark: boolean;
  graph: LineageGraph;
  mode: "list" | "graph";
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[];
  flowData: { nodes: Node[]; edges: Edge[] };
  selectedNode: { [k: string]: any; id: string; kind: string; title: string } | undefined;
};

function LineageGraphView({
  isDark,
  graph,
  mode,
  setSelectedNodeId,
  grouped,
  flowData,
  selectedNode,
}: LineageGraphViewProps) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span className="lbl">
          {graph.nodes.length} records, {graph.edges.length} links. Select one to see its details.
        </span>
        {graph.compliance_view && <Badge variant="accent">Compliance full view</Badge>}
      </div>

      {mode === "graph" ? (
        <>
          <div className="lineage-flow-box">
            <ReactFlow
              nodes={flowData.nodes}
              edges={flowData.edges}
              colorMode={isDark ? "dark" : "light"}
              fitView
              fitViewOptions={{ padding: 0.22 }}
              nodesDraggable={false}
              nodesConnectable={false}
              onNodeClick={(_ev, node) => setSelectedNodeId(node.id)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} size={1} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          {selectedNode && (
            <div className="card" style={{ padding: "10px 12px", fontSize: 12.5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <b>{selectedNode.title}</b>
                <Badge variant="outline">{LABELS[selectedNode.kind] ?? selectedNode.kind}</Badge>
              </div>
              <div className="mono" style={{ fontSize: 11.5, marginTop: 4 }}>
                id: {selectedNode.id}
                {selectedNode["label"]
                  ? ` · all=${selectedNode["label"].all_of.join(",") || "∅"} · any=${selectedNode["label"].any_of.join(",") || "∅"}`
                  : ""}
                {selectedNode["requested_by"] ? ` · by ${selectedNode["requested_by"]}` : ""}
                {selectedNode["approver"] ? ` · approver ${selectedNode["approver"]}` : ""}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {grouped.map((group) => (
            <div
              key={group.kind}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "12px 14px",
                background: "var(--panel)",
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--muted-text)",
                  marginBottom: 8,
                }}
              >
                {group.label}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {group.nodes.map((n) => (
                  <div
                    key={n.id}
                    className="row"
                    style={{ margin: 0, justifyContent: "space-between", flexWrap: "wrap" }}
                  >
                    <span>
                      <b>{n.title}</b>
                    </span>
                    {n["label"] ? (
                      <span className="mono" style={{ fontSize: 11 }}>
                        all={n["label"].all_of.join(",") || "∅"} any=
                        {n["label"].any_of.join(",") || "∅"}
                      </span>
                    ) : n["requested_by"] ? (
                      <span className="lbl">by {n["requested_by"]}</span>
                    ) : n["approver"] ? (
                      <span className="lbl">approver: {n["approver"]}</span>
                    ) : n["session_id"] || n["sandbox_id"] ? (
                      <span className="mono" style={{ fontSize: 11 }}>
                        {n["session_id"] ?? n["sandbox_id"]}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}

          {graph.edges.length > 0 && (
            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
              <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                Flow edges
              </div>
              <div className="mono" style={{ fontSize: 12, lineHeight: 1.6 }}>
                {graph.edges.map((e, i) => (
                  <div key={i}>
                    {e.from} —[{e.relation}]→ {e.to}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

function LineagePanel({
  onClose,
  isDark,
  graph,
  error,
  mode,
  setMode,
  setSelectedNodeId,
  grouped,
  flowData,
  selectedNode,
}: LineagePanelProps) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="How this was made" onClick={onClose}>
      <div
        className="dialog"
        style={{ maxWidth: 920, maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Shield size={17} color="var(--brand-accent)" />
            How this was made
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <SegmentedControl<"graph" | "list">
              size="sm"
              variant="tray"
              aria-label="Show as"
              value={mode}
              onChange={(next) => setMode(next)}
              options={[
                { value: "graph", label: "Graph", icon: <GitFork size={12} /> },
                { value: "list", label: "List", icon: <List size={12} /> },
              ]}
            />
            <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
              <X size={15} />
            </Button>
          </div>
        </div>

        {error ? (
          <div className="alert-box">{error}</div>
        ) : graph ? (
          <LineageGraphView
            isDark={isDark}
            graph={graph}
            mode={mode}
            setSelectedNodeId={setSelectedNodeId}
            grouped={grouped}
            flowData={flowData}
            selectedNode={selectedNode}
          />
        ) : (
          <div style={{ padding: "8px 0" }}>
            <ThinkingState
              status="thinking"
              title="Tracing lineage"
              showTimer={false}
              variant="minimal"
              collapsible={false}
              steps={[
                { id: "graph", label: "Tracing provenance and resolving lineage graph…", status: "active" },
              ]}
            />
          </div>
        )}

        <div className="actions">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LineageModal({ messageId, artifactId, taskId, onClose }: LineageModalProps) {
  const { isDark } = useTheme();
  const [graph, setGraph] = useState<LineageGraph | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const { setSelectedNodeId, grouped, flowData, selectedNode } = useLineageGraph({
    messageId,
    artifactId,
    taskId,
    onClose,
    isDark,
    graph,
    setGraph,
    setError,
  });

  return (
    <LineagePanel
      onClose={onClose}
      isDark={isDark}
      graph={graph}
      error={error}
      mode={mode}
      setMode={setMode}
      setSelectedNodeId={setSelectedNodeId}
      grouped={grouped}
      flowData={flowData}
      selectedNode={selectedNode}
    />
  );
}
