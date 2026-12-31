import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridCellDetail, type GridRow } from "@/lib/grids/grid-types";

export type AskAgain = (opts: {
  row_ids?: string[];
  column_ids?: string[];
  replace_corrections?: boolean;
}) => Promise<void>;

const ANSWER_CHANGED = "This answer has changed. Look at it again first.";

const sameAnswers = (a: GridCellDetail, b: GridCellDetail) =>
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

function useAnswerCorrection({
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
}: UseAnswerCorrectionOptions) {
  const [editValue, setEditValue] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editSource, setEditSource] = useState<{ quote: string; page: number | null } | null>(null);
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

function useCellReruns({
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

export function useCellAnswer({
  gridId,
  spaceId,
  rowId,
  columnId,
  cellSignature,
  onRowsUpdated,
  onAskAgain,
  quiet = false,
}: {
  gridId: string;
  spaceId: string;
  rowId: string;
  columnId: string;
  cellSignature?: string;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  quiet?: boolean;
}) {
  const cellKey = `${gridId}:${rowId}:${columnId}`;
  const activeCellKeyRef = useRef(cellKey);
  activeCellKeyRef.current = cellKey;
  const [justChanged, setJustChanged] = useState(false);
  const [detail, setDetail] = useState<GridCellDetail | null>(null);
  useEffect(() => {
    if (!justChanged) return;
    const timer = window.setTimeout(() => setJustChanged(false), 1500);
    return () => window.clearTimeout(timer);
  }, [justChanged, detail]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const shownRef = useRef<GridCellDetail | null>(null);
  const load = useCallback(
    async (silent = false) => {
      const reqKey = `${gridId}:${rowId}:${columnId}`;
      const seq = ++loadSeqRef.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const d = await gridsApi.getCell(gridId, rowId, columnId);
        if (loadSeqRef.current !== seq || activeCellKeyRef.current !== reqKey) return;
        if (d.row.row_id !== rowId || d.column.column_id !== columnId) return;
        if (shownRef.current && !sameAnswers(shownRef.current, d)) setJustChanged(true);
        shownRef.current = d;
        setDetail(d);
        setError(null);
        setLoading(false);
      } catch (err) {
        if (loadSeqRef.current !== seq || activeCellKeyRef.current !== reqKey) return;
        setLoading(false);
        setError((err as Error).message || "This answer is no longer available.");
      }
    },
    [gridId, rowId, columnId],
  );
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const lastSigRef = useRef<string | undefined>(cellSignature);
  useEffect(() => {
    activeCellKeyRef.current = `${gridId}:${rowId}:${columnId}`;
    loadSeqRef.current += 1;
    lastSigRef.current = cellSignature;
    shownRef.current = null;
    setJustChanged(false);
    setDetail(null);
    setError(null);
    setEditing(false);
    setSaving(false);
    setRerunning(false);
    void load(false);
  }, [gridId, rowId, columnId, load]);
  useEffect(() => {
    if (cellSignature === lastSigRef.current) return;
    lastSigRef.current = cellSignature;
    void load(true);
  }, [cellSignature, load]);
  const currentDetail =
    detail && detail.row.row_id === rowId && detail.column.column_id === columnId ? detail : null;
  const [editStated, setEditStated] = useState(true);
  const {
    editValue,
    setEditValue,
    editReason,
    setEditReason,
    editSource,
    setEditSource,
    startCorrect,
    submitChange,
  } = useAnswerCorrection({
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
  });
  const { handleRerunCell, handleReadFileAgain } = useCellReruns({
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
  });
  return {
    detail: currentDetail,
    loading,
    error,
    justChanged,
    saving,
    rerunning,
    startCorrect,
    submitChange,
    handleRerunCell,
    handleReadFileAgain,
    form: {
      editing,
      setEditing,
      editStated,
      setEditStated,
      editValue,
      setEditValue,
      editReason,
      setEditReason,
      editSource,
      setEditSource,
    },
  };
}

export type CellAnswer = ReturnType<typeof useCellAnswer>;
