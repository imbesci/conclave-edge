import { toolInWords } from "@/lib/agents/tool-choice";
import { type PlatformConfig, type ToolApprovalEntry, api } from "@/lib/api";
import { humanToolName } from "@/lib/format/tools";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import { useToolCatalog } from "../pickers/useToolCatalog";
import { useToolApprovals } from "./hooks/useToolApprovals";
import { useRuleOptions } from "./useRuleOptions";

export function useToolApprovalRules(
  platform: PlatformConfig | undefined,
  isPlatform: boolean,
  isCompliance: boolean,
) {
  const toolApprovalsState = useToolApprovals();
  const { setToolRows } = toolApprovalsState;
  const [busyTool, setBusyTool] = useState<string | null>(null);
  const toggleToolApproval = async (row: ToolApprovalEntry) => {
    const nextMode = row.effective_mode === "required" ? "none" : "required";
    setBusyTool(row.tool);
    try {
      const updated = await api.setToolApproval(
        row.tool,
        nextMode,
        nextMode === "required"
          ? "Promoted to require Temporal approval"
          : "Unpromoted to auto-run without confirmation",
      );
      setToolRows((prev) => prev.map((x) => (x.tool === row.tool ? { ...x, ...updated } : x)));
      const msg =
        nextMode === "required"
          ? `Promoted "${row.tool}" to require approval (Temporal)`
          : `Unpromoted "${row.tool}" to run without confirmation`;
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message || "Could not update tool approval mode");
    } finally {
      setBusyTool(null);
    }
  };
  const resetToolApproval = async (row: ToolApprovalEntry) => {
    setBusyTool(row.tool);
    try {
      const updated = await api.resetToolApproval(row.tool);
      setToolRows((prev) => prev.map((x) => (x.tool === row.tool ? { ...x, ...updated } : x)));
      const msg = `Reset "${row.tool}" back to default (${updated.default_mode === "required" ? "Approval needed" : "No approval"})`;
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message || "Could not reset tool approval mode");
    } finally {
      setBusyTool(null);
    }
  };
  const [notice, setNotice] = useState<string | null>(null);
  const { servers: catalog, failed: noCatalog } = useToolCatalog(platform);
  const servers = useMemo(() => catalog ?? [], [catalog]);
  const nameOfTool = (pattern: string) => toolInWords(servers, pattern) ?? humanToolName(pattern);
  const ruleOptions = useRuleOptions(isPlatform, isCompliance, servers);
  return {
    toolApprovalsState,
    busyTool,
    toggleToolApproval,
    resetToolApproval,
    notice,
    setNotice,
    noCatalog,
    servers,
    nameOfTool,
    ruleOptions,
  };
}
