import "@xyflow/react/dist/style.css";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";

import { api, type LineageGraph } from "@/lib/api";
import { useTheme } from "@/lib/interface/theme";
import { useLineageFlow } from "./useLineageFlow";
import { LABELS } from "./lineage-constants";
import { LineagePanel } from "./LineagePanel";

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
