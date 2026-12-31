import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import { type Dispatch, type SetStateAction, useRef, useState } from "react";
import { toast } from "sonner";
import { useGridData } from "./useGridData";

type UseGridActionsOptions = {
  gridId: string;
  gridData: ReturnType<typeof useGridData>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameVal: string;
};
export function useGridActions({ gridId, gridData, setRenaming, renameVal }: UseGridActionsOptions) {
  const { grid, setGrid, refreshChanges } = gridData;

  const renameDoneRef = useRef(false);
  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const trimmed = renameVal.trim();
    setRenaming(false);
    if (!grid || !trimmed || trimmed === grid.title) return;
    try {
      await gridsApi.renameGrid(gridId, trimmed);
      setGrid((prev) => (prev ? { ...prev, title: trimmed } : prev));
    } catch (err) {
      toast.error((err as Error).message || "Could not rename grid");
    }
  };
  const handleAskAgain = async (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => {
    try {
      const res = await gridsApi.askAgain(gridId, opts);
      if (res.corrected_kept > 0 && !opts.replace_corrections) {
        if (res.asked === 0) {
          const replace = await confirmDialog({
            title: `Replace ${res.corrected_kept} correction${res.corrected_kept === 1 ? "" : "s"}?`,
            body: `${res.corrected_kept} cell${res.corrected_kept === 1 ? " was" : "s were"} corrected by a person. The agent's new answers will take their place.`,
            confirm: "Ask again",
            danger: true,
          });
          if (replace) return await handleAskAgain({ ...opts, replace_corrections: true });
        } else {
          toast.info(
            `Queued ${res.asked} cell${res.asked === 1 ? "" : "s"}. Kept ${res.corrected_kept} corrected cell${res.corrected_kept === 1 ? "" : "s"} unchanged.`,
          );
        }
      } else if (res.asked > 0) {
        toast.success(`Queued ${res.asked} cell${res.asked === 1 ? "" : "s"} to be answered`);
      } else {
        toast.info("No matching cells to ask right now.");
      }
      await refreshChanges();
    } catch (err) {
      toast.error((err as Error).message || "Could not ask questions again");
    }
  };
  const handleStop = async () => {
    try {
      const res = await gridsApi.stopWork(gridId);
      toast.success(res.stopped ? `Stopped ${res.stopped} pending cells` : "Stopped");
      await refreshChanges();
    } catch (err) {
      toast.error((err as Error).message || "Could not stop work");
    }
  };
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await gridsApi.exportExcel(gridId, true);
      if (res.saved) {
        toast.success(`Downloaded ${res.filename} and saved a copy in ${grid?.space_name}`);
      } else {
        toast.success(
          res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`,
        );
        if (res.saveReason)
          setGrid((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel");
    } finally {
      setExporting(false);
    }
  };
  return { renameDoneRef, handleRename, handleAskAgain, handleStop, exporting, handleExport };
}
