import type { PdfSelection } from "@/components/review/pdf/pdf-document-types";
import { bestEvidence, nextAttentionInFile, nextInFile, valueFromSelection } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import { useMemo, useRef, useEffect } from "react";
import { useCellAnswer } from "../../cell/useCellAnswer";
import type { Passage } from "../grid-review-types";

type UseAnswerEditingOptions = {
  placeKey: string;
  grid: GridDetail;
  row: GridRow;
  column: GridColumn;
  filterMode: "all" | "unchecked" | "attention";
  following: GridRow | null;
  actionsRef: React.RefObject<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>;
  useSelectionRef: React.RefObject<((s: PdfSelection) => void) | null>;
  onPassage: (p: Passage) => void;
  onNext: () => void;
  onNextFile: () => void;
  onDone: () => void;
  state: ReturnType<typeof useCellAnswer>;
};

export function useAnswerEditing({
  placeKey,
  grid,
  row,
  column,
  filterMode,
  following,
  actionsRef,
  useSelectionRef,
  onPassage,
  onNext,
  onNextFile,
  onDone,
  state,
}: UseAnswerEditingOptions) {
  const { detail, justChanged, saving } = state;

  const { editing, setEditing } = state.form;
  const answer = detail?.answer ?? null;
  const evidence = useMemo(
    () => (answer?.evidence.length ? answer.evidence : (detail?.agent_answer?.evidence ?? [])),
    [answer, detail?.agent_answer],
  );
  const shownAtRef = useRef(0);
  useEffect(() => {
    if (!detail) return;
    shownAtRef.current = Date.now();
    const at = bestEvidence(evidence, answer?.display ?? "");
    onPassage({ key: placeKey, evidence: evidence[at] ?? null, others: evidence });
  }, [detail?.answer?.answer_id, detail?.agent_answer?.answer_id, Boolean(detail), placeKey]);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (editing) box?.scrollIntoView?.({ block: "end" });
    else box?.closest("li")?.scrollIntoView?.({ block: "nearest" });
  }, [detail, editing]);
  const checked = answer?.kind === "correction" || answer?.kind === "confirmation";
  const busy = detail?.state === "queued" || detail?.state === "running";
  const canConfirm = grid.can_edit && Boolean(detail?.agent_answer) && !checked;
  const left =
    filterMode === "attention"
      ? nextAttentionInFile(row, grid.columns, column.column_id)
      : nextInFile(row, grid.columns, column.column_id);
  const goOn = () => (left ? onNext() : following ? onNextFile() : onDone());
  const save = async (action: "correct" | "confirm") => {
    if ((await state.submitChange(action)) && left) onNext();
  };
  actionsRef.current = {
    confirm: () => {
      if (!detail || editing || saving || justChanged || Date.now() - shownAtRef.current < 350) return;
      if (canConfirm) void save("confirm");
      else if (checked || !grid.can_edit) goOn();
    },
    correct: () => {
      if (grid.can_edit && detail && !editing) state.startCorrect();
    },
    cancelEdit: () => {
      if (!editing) return false;
      setEditing(false);
      return true;
    },
  };
  useSelectionRef.current = (s) => {
    const value = valueFromSelection(column, s.text);
    if (editing) {
      if (value !== null) {
        state.form.setEditStated(true);
        state.form.setEditValue(value);
      }
      state.form.setEditSource({ quote: s.text, page: s.page });
    } else {
      const kept = answer?.stated && value === null ? answer.display : "";
      state.startCorrect({ value: value ?? kept, quote: s.text, page: s.page });
    }
  };
  return { editing, setEditing, answer, evidence, boxRef, checked, busy, canConfirm, left, goOn, save };
}
