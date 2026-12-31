import type { GridCellDetail } from "@/lib/grids/grid-types";
import { gridsApi } from "@/lib/grids/grids-api";
import { confirmDialog } from "@/lib/interface/confirm";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import type { AskAgain } from "./useCellAnswer";

type UseCellRerunsOptions = {
  gridId: string;
  spaceId: string;
  rowId: string;
  columnId: string;
  onAskAgain: AskAgain;
  activeCellKeyRef: RefObject<string>;
  load: (silent?: boolean) => Promise<void>;
  rerunning: boolean;
  setRerunning: Dispatch<SetStateAction<boolean>>;
  currentDetail: GridCellDetail | null;
};
export function useCellReruns({
  gridId,
  spaceId,
  rowId,
  columnId,
  onAskAgain,
  activeCellKeyRef,
  load,
  rerunning,
  setRerunning,
  currentDetail,
}: UseCellRerunsOptions) {
  const handleRerunCell = async () => {
    if (rerunning || !currentDetail) return;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    const targetRowId = currentDetail.row.row_id;
    const targetColId = currentDetail.column.column_id;
    const isCorrected = currentDetail.answer?.kind === "correction";
    let replace = false;
    if (isCorrected) {
      if (
        !(await confirmDialog({
          title: "Replace this correction?",
          body: "A person corrected this cell. The agent's new answer will take its place.",
          confirm: "Ask again",
          danger: true,
        }))
      ) {
        return;
      }
      replace = true;
    }
    setRerunning(true);
    try {
      await onAskAgain({ row_ids: [targetRowId], column_ids: [targetColId], replace_corrections: replace });
      if (activeCellKeyRef.current === reqKey) {
        await load(true);
      }
    } finally {
      if (activeCellKeyRef.current === reqKey) {
        setRerunning(false);
      }
    }
  };
  const handleReadFileAgain = async () => {
    if (!currentDetail) return;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    try {
      await gridsApi.readFileAgain(spaceId, currentDetail.row.artifact_id);
      toast.success("Queued file to read again");
      if (activeCellKeyRef.current === reqKey) {
        await load(true);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not queue file to read again");
    }
  };
  return { handleRerunCell, handleReadFileAgain };
}
