import { ApiError } from "@/lib/api";
import type { GridCellDetail, GridRow } from "@/lib/grids/grid-types";
import { gridsApi } from "@/lib/grids/grids-api";
import { type RefObject, type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

const ANSWER_CHANGED = "This answer has changed. Look at it again first.";
export const sameAnswers = (a: GridCellDetail, b: GridCellDetail) =>
  a.answer?.answer_id === b.answer?.answer_id && a.agent_answer?.answer_id === b.agent_answer?.answer_id;
type UseAnswerCorrectionOptions = {
  gridId: string;
  rowId: string;
  columnId: string;
  onRowsUpdated: (rows: GridRow[]) => void;
  quiet: boolean;
  activeCellKeyRef: RefObject<string>;
  shownRef: RefObject<GridCellDetail | null>;
  load: (silent?: boolean) => Promise<void>;
  setEditing: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  currentDetail: GridCellDetail | null;
  editStated: boolean;
  setEditStated: Dispatch<SetStateAction<boolean>>;
};
type UseStartCorrectOptions = {
  setEditing: Dispatch<SetStateAction<boolean>>;
  currentDetail: GridCellDetail | null;
  setEditStated: Dispatch<SetStateAction<boolean>>;
  setEditValue: Dispatch<SetStateAction<string>>;
  setEditReason: Dispatch<SetStateAction<string>>;
  setEditSource: Dispatch<SetStateAction<{ quote: string; page: number | null } | null>>;
};
function useStartCorrect({
  setEditing,
  currentDetail,
  setEditStated,
  setEditValue,
  setEditReason,
  setEditSource,
}: UseStartCorrectOptions) {
  const startCorrect = (from?: { value: string; quote: string; page: number | null }) => {
    if (!currentDetail) return;
    setEditSource(from ? { quote: from.quote, page: from.page } : null);
    setEditReason("");
    setEditing(true);
    if (from) {
      setEditStated(true);
      setEditValue(from.value);
      return;
    }
    const ans = currentDetail.answer;
    setEditStated(ans ? ans.stated : true);
    if (!ans || !ans.stated) {
      setEditValue("");
    } else if (currentDetail.column.answer_type === "list" && Array.isArray(ans.value)) {
      setEditValue((ans.value as string[]).join("\n"));
    } else if (currentDetail.column.answer_type === "yes_no") {
      setEditValue(ans.value === true ? "Yes" : ans.value === false ? "No" : "");
    } else if (ans.value !== null && ans.value !== undefined) {
      setEditValue(String(ans.value));
    } else {
      setEditValue(ans.display || "");
    }
  };
  return startCorrect;
}
type UseAnswerChangeOptions = {
  options: UseAnswerCorrectionOptions;
  editValue: string;
  setEditValue: Dispatch<SetStateAction<string>>;
  editReason: string;
  setEditReason: Dispatch<SetStateAction<string>>;
  editSource: { quote: string; page: number | null } | null;
  setEditSource: Dispatch<SetStateAction<{ quote: string; page: number | null } | null>>;
};
function useAnswerChange({
  options,
  editValue,
  setEditValue,
  editReason,
  setEditReason,
  editSource,
  setEditSource,
}: UseAnswerChangeOptions) {
  const {
    gridId,
    rowId,
    columnId,
    onRowsUpdated,
    quiet,
    activeCellKeyRef,
    shownRef,
    load,
    setEditing,
    saving,
    setSaving,
    currentDetail,
    editStated,
    setEditStated,
  } = options;
  const startCorrect = useStartCorrect({
    setEditing,
    currentDetail,
    setEditStated,
    setEditValue,
    setEditReason,
    setEditSource,
  });
  const submitChange = async (action: "correct" | "confirm" | "withdraw"): Promise<boolean> => {
    if (saving || !currentDetail) return false;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    const targetRowId = currentDetail.row.row_id;
    const targetColId = currentDetail.column.column_id;
    setSaving(true);
    try {
      if (action !== "correct") {
        const now = await gridsApi.getCell(gridId, targetRowId, targetColId);
        if (!sameAnswers(currentDetail, now)) {
          toast.error(ANSWER_CHANGED);
          if (activeCellKeyRef.current === reqKey) await load(true);
          return false;
        }
      }
      const payload =
        action === "correct"
          ? {
              action,
              stated: editStated,
              value:
                currentDetail.column.answer_type === "list"
                  ? editValue
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : editValue,
              reason: editReason.trim(),
              ...(editSource && editStated ? { source: editSource } : {}),
            }
          : {
              action,
              reason: "",
              answer_id: currentDetail.answer?.answer_id,
              agent_answer_id: currentDetail.agent_answer?.answer_id,
            };
      const res = await gridsApi.changeCell(gridId, targetRowId, targetColId, payload);
      onRowsUpdated(res.rows);
      if (!quiet)
        toast.success(
          action === "correct"
            ? "Correction saved"
            : action === "confirm"
              ? "Answer confirmed"
              : "Reverted to agent answer",
        );
      if (activeCellKeyRef.current === reqKey) {
        setEditing(false);
        shownRef.current = null;
        await load(true);
      }
      return true;
    } catch (err) {
      toast.error((err as Error).message || "Could not save change");
      if (err instanceof ApiError && err.status === 409 && activeCellKeyRef.current === reqKey)
        await load(true);
      return false;
    } finally {
      if (activeCellKeyRef.current === reqKey) {
        setSaving(false);
      }
    }
  };
  return { startCorrect, submitChange };
}
export function useAnswerCorrection(options: UseAnswerCorrectionOptions) {
  const [editValue, setEditValue] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editSource, setEditSource] = useState<{ quote: string; page: number | null } | null>(null);
  const { startCorrect, submitChange } = useAnswerChange({
    options,
    editValue,
    setEditValue,
    editReason,
    setEditReason,
    editSource,
    setEditSource,
  });

  return {
    editValue,
    setEditValue,
    editReason,
    setEditReason,
    editSource,
    setEditSource,
    startCorrect,
    submitChange,
  };
}
