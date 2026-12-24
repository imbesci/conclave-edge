import {
  Background,
  Controls,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import { GitFork, List, Shield } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { api, type LineageGraph } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { Badge, Button } from "../ui/primitives";

const ORDER = ["space", "source", "task", "artifact", "approval", "release", "message"];
const LABELS: Record<string, string> = {
  space: "Space & epoch",
  source: "Source records",
  task: "Agent tasks",
  artifact: "Exported artifacts",
  approval: "Approvals & actions",
  release: "Compliance release",
  message: "Delivered messages",
};

const KIND_ACCENT: Record<string, string> = {
  space: "#6366f1",
  source: "#059669",
  task: "#2563eb",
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

export function LineageModal({ messageId, artifactId, taskId, onClose }: LineageModalProps) {
  const { isDark } = useTheme();
  const [graph, setGraph] = useState<LineageGraph | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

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

  const flowData = useMemo<{ nodes: Node[]; edges: Edge[] }>(() => {
    if (!graph) return { nodes: [], edges: [] };
    const colGap = 245;
    const rowGap = 86;
    const nodes: Node[] = [];
    let colIdx = 0;

    for (const group of grouped) {
      group.nodes.forEach((n, rowIdx) => {
        const accent = KIND_ACCENT[n.kind] ?? "#2563eb";
        const sub =
          n["label"]
            ? `all=${n["label"].all_of.join(",") || "∅"}`
            : n["requested_by"]
              ? `by ${n["requested_by"]}`
              : n["approver"]
                ? `approver: ${n["approver"]}`
                : n.kind;
        nodes.push({
          id: n.id,
          position: { x: 24 + colIdx * colGap, y: 24 + rowIdx * rowGap },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          data: {
            label: (
              <div style={{ textAlign: "left", lineHeight: 1.3 }}>
                <div
                  style={{
                    fontSize: 9.5,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                    color: accent,
                    marginBottom: 2,
                  }}
                >
                  {group.label}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: 175,
                  }}
                >
                  {n.title}
                </div>
                <div
                  style={{
                    fontSize: 10.5,
                    opacity: 0.7,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: 175,
                  }}
                >
                  {sub}
                </div>
              </div>
            ),
          },
          style: {
            width: 200,
            padding: "8px 10px",
            borderRadius: 10,
            border: `1px solid ${selectedNodeId === n.id ? accent : isDark ? "#2f2f35" : "#d4d4d8"}`,
            borderLeft: `3px solid ${accent}`,
            background: isDark ? "#141418" : "#ffffff",
            color: isDark ? "#fafafa" : "#09090b",
            boxShadow:
              selectedNodeId === n.id
                ? `0 0 0 2px ${accent}33`
                : "0 1px 2px rgba(0,0,0,0.06)",
          },
        });
      });
      colIdx++;
    }

    const edges: Edge[] = graph.edges.map((e, i) => ({
      id: `e-${i}-${e.from}-${e.to}`,
      source: e.from,
      target: e.to,
      label: e.relation,
      animated: e.relation === "produced" || e.relation === "released",
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      style: { stroke: isDark ? "#71717a" : "#71717a", strokeWidth: 1.5 },
      labelStyle: { fontSize: 10, fill: isDark ? "#d4d4d8" : "#52525b", fontWeight: 500 },
      labelBgStyle: { fill: isDark ? "#18181b" : "#fafafa", fillOpacity: 0.9 },
    }));

    return { nodes, edges };
  }, [graph, grouped, isDark, selectedNodeId]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? graph?.nodes.find((n) => n.id === selectedNodeId) : undefined),
    [graph, selectedNodeId],
  );

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Provenance and lineage"
      onClick={onClose}
    >
      <div
        className="dialog"
        style={{ maxWidth: 920, maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Shield size={17} color="var(--brand-accent)" />
            Provenance &amp; lineage
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Button
              variant={mode === "graph" ? "default" : "outline"}
              size="sm"
              onClick={() => setMode("graph")}
            >
              <GitFork size={13} />
              DAG Graph
            </Button>
            <Button
              variant={mode === "list" ? "default" : "outline"}
              size="sm"
              onClick={() => setMode("list")}
            >
              <List size={13} />
              List
            </Button>
            <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
              ×
            </Button>
          </div>
        </div>

        {error ? (
          <div className="alert-box">{error}</div>
        ) : graph ? (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <span className="lbl">
                Space <span className="mono" style={{ fontSize: 11.5 }}>{graph.space_id}</span> · epoch{" "}
                {graph.epoch} · {graph.nodes.length} nodes · {graph.edges.length} links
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
                        textTransform: "uppercase",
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
        ) : (
          <div className="lbl">Tracing provenance…</div>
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
