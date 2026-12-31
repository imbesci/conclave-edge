import { Button } from "@/components/ui/Button";
import type { GridDetail, GridRow, GridCellDetail } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { ArrowRight, Check, Edit3, History, RefreshCw, RotateCcw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useAnswerEditing } from "./hooks/useAnswerEditing";
import { useCellAnswer } from "../cell/useCellAnswer";

type AnswerActionsProps = {
  grid: GridDetail;
  following: GridRow | null;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answerEditing: ReturnType<typeof useAnswerEditing>;
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
};
export function AnswerActions({
  grid,
  following,
  state,
  detail,
  answerEditing,
  showHistory,
  setShowHistory,
}: AnswerActionsProps) {
  const { justChanged, saving, rerunning } = state;
  const { checked, busy, canConfirm, left, goOn, save } = answerEditing;

  return (
    <div className="flex items-center gap-2 flex-wrap max-[820px]:sticky max-[820px]:bottom-0 max-[820px]:z-10 max-[820px]:-mx-3 max-[820px]:-mb-[13px] max-[820px]:rounded-b-xl max-[820px]:px-3 max-[820px]:py-2 max-[820px]:bg-[var(--card)] max-[820px]:border-t max-[820px]:border-[var(--line)]">
      {canConfirm && (
        <Button variant="accent" disabled={saving || justChanged} onClick={() => void save("confirm")}>
          <Check size={15} /> Confirm
        </Button>
      )}
      {checked && (left || following) && (
        <Button variant="accent" onClick={goOn}>
          {left ? "Next question" : "Next file"} <ArrowRight size={14} />
        </Button>
      )}
      {grid.can_edit && (
        <Button onClick={() => state.startCorrect()}>
          <Edit3 size={13} /> Correct
        </Button>
      )}
      {grid.can_edit && checked && detail.agent_answer && (
        <Button
          variant="ghost"
          size="icon"
          title="Undo: use the agent's answer"
          aria-label="Undo: use the agent's answer"
          disabled={saving || justChanged}
          onClick={() => void state.submitChange("withdraw")}
        >
          <RotateCcw size={14} />
        </Button>
      )}
      {grid.can_ask && (
        <Button
          variant="ghost"
          size="icon"
          title="Ask the agent again"
          aria-label="Ask the agent again"
          disabled={rerunning || busy}
          onClick={() => void state.handleRerunCell()}
        >
          <RefreshCw size={14} className={cn((rerunning || busy) && "animate-spin")} />
        </Button>
      )}
      {detail.history.length > 0 && (
        <Button
          variant="ghost"
          size="icon"
          title="History"
          aria-label="History"
          aria-expanded={showHistory}
          onClick={() => setShowHistory((s) => !s)}
        >
          <History size={14} />
        </Button>
      )}
    </div>
  );
}
