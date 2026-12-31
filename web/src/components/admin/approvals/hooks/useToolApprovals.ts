import { type ToolApprovalEntry, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState, useCallback, useEffect, useMemo } from "react";

export function useToolApprovals(): {
  toolRows: ToolApprovalEntry[];
  setToolRows: Dispatch<SetStateAction<ToolApprovalEntry[]>>;
  toolsLoading: boolean;
  toolCounts: { all: number; required: number; none: number; overridden: number };
  toolModeFilter: "required" | "none" | "all" | "overridden";
  setToolModeFilter: Dispatch<SetStateAction<"required" | "none" | "all" | "overridden">>;
  toolSearch: string;
  setToolSearch: Dispatch<SetStateAction<string>>;
  groupedTools: { server_id: string; server_label: string; items: ToolApprovalEntry[] }[];
} {
  const [toolRows, setToolRows] = useState<ToolApprovalEntry[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const loadToolApprovals = useCallback(async () => {
    setToolsLoading(true);
    try {
      const rows = await api.toolApprovals();
      setToolRows(Array.isArray(rows) ? rows : []);
    } catch {
    } finally {
      setToolsLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadToolApprovals();
  }, [loadToolApprovals]);
  const toolCounts = useMemo(() => {
    let required = 0,
      none = 0,
      overridden = 0;
    for (const r of toolRows) {
      if (r.effective_mode === "required") required++;
      else none++;
      if (r.overridden) overridden++;
    }
    return { all: toolRows.length, required, none, overridden };
  }, [toolRows]);
  const [toolModeFilter, setToolModeFilter] = useState<"all" | "required" | "none" | "overridden">("all");
  const [toolSearch, setToolSearch] = useState("");
  const groupedTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    const groups = new Map<string, { server_id: string; server_label: string; items: ToolApprovalEntry[] }>();
    for (const r of toolRows) {
      if (toolModeFilter === "required" && r.effective_mode !== "required") continue;
      if (toolModeFilter === "none" && r.effective_mode !== "none") continue;
      if (toolModeFilter === "overridden" && !r.overridden) continue;
      if (
        q &&
        ![r.tool, r.label, r.server_label, r.server_id, r.description].some((s) =>
          (s ?? "").toLowerCase().includes(q),
        )
      )
        continue;
      const g = groups.get(r.server_id) ?? {
        server_id: r.server_id,
        server_label: r.server_label,
        items: [],
      };
      g.items.push(r);
      groups.set(r.server_id, g);
    }
    return [...groups.values()];
  }, [toolRows, toolModeFilter, toolSearch]);
  return {
    toolRows,
    setToolRows,
    toolsLoading,
    toolCounts,
    toolModeFilter,
    setToolModeFilter,
    toolSearch,
    setToolSearch,
    groupedTools,
  };
}
