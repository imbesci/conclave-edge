import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { gridsApi } from "@/lib/grids/grids-api";
import { type GridCellDetail, type GridRow } from "@/lib/grids/grid-types";
import { sameAnswers, useAnswerCorrection } from "./useAnswerCorrection";
import { useCellReruns } from "./useCellReruns";

export type AskAgain = (opts: {
  row_ids?: string[];
  column_ids?: string[];
  replace_corrections?: boolean;
}) => Promise<void>;

type UseAnswerLoadingOptions = {
  gridId: string;
  rowId: string;
  columnId: string;
  cellSignature: string | undefined;
  activeCellKeyRef: RefObject<string>;
  justChanged: boolean;
  setJustChanged: Dispatch<SetStateAction<boolean>>;
  detail: GridCellDetail | null;
  setDetail: Dispatch<SetStateAction<GridCellDetail | null>>;
};

function useAnswerLoading({
  gridId,
  rowId,
  columnId,
  cellSignature,
  activeCellKeyRef,
  justChanged,
  setJustChanged,
  detail,
  setDetail,
}: UseAnswerLoadingOptions) {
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
  return { loading, error, shownRef, load, editing, setEditing, saving, setSaving, rerunning, setRerunning };
}

type UseCellAnswerOptions = {
  gridId: string;
  spaceId: string;
  rowId: string;
  columnId: string;
  cellSignature?: string;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  quiet?: boolean;
};

export function useCellAnswer({
  gridId,
  spaceId,
  rowId,
  columnId,
  cellSignature,
  onRowsUpdated,
  onAskAgain,
  quiet = false,
}: UseCellAnswerOptions) {
  const cellKey = `${gridId}:${rowId}:${columnId}`;
  const activeCellKeyRef = useRef(cellKey);
  activeCellKeyRef.current = cellKey;
  const [justChanged, setJustChanged] = useState(false);
  const [detail, setDetail] = useState<GridCellDetail | null>(null);
  const { loading, error, shownRef, load, editing, setEditing, saving, setSaving, rerunning, setRerunning } =
    useAnswerLoading({
      gridId,
      rowId,
      columnId,
      cellSignature,
      activeCellKeyRef,
      justChanged,
      setJustChanged,
      detail,
      setDetail,
    });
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
