import { Button } from "@/components/ui/Button";
import type { GridCellDetail } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { BookOpenCheck, Check, Edit3, RefreshCw, RotateCcw } from "lucide-react";
import { useCellAnswer } from "./useCellAnswer";

type CellInspectorFooterProps = {
  canEdit: boolean;
  canAsk: boolean;
  onReview: (() => void) | undefined;
  d: GridCellDetail;
  cell: ReturnType<typeof useCellAnswer>;
  checked: boolean;
  busy: boolean;
};
export function CellInspectorFooter({
  canEdit,
  canAsk,
  onReview,
  d,
  cell,
  checked,
  busy,
}: CellInspectorFooterProps) {
  const { justChanged, saving, rerunning, startCorrect, submitChange, handleRerunCell } = cell;

  return (
    <footer className="flex-none flex items-center justify-between gap-2 px-3.5 py-2.5 max-[900px]:pb-[max(10px,env(safe-area-inset-bottom))] border-t border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_45%,var(--card))]">
      <div className="flex items-center gap-1.5 flex-wrap">
        {canEdit && d.agent_answer && !checked && (
          <Button
            size="sm"
            variant="accent"
            disabled={saving || justChanged}
            onClick={() => void submitChange("confirm")}
          >
            <Check size={13} /> Confirm
          </Button>
        )}
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => startCorrect()}>
            <Edit3 size={12} /> Correct
          </Button>
        )}
        {onReview && (
          <Button
            size="sm"
            variant={canEdit && d.agent_answer && !checked ? "outline" : "accent"}
            title="Check it in the document"
            aria-label="Open in document"
            onClick={onReview}
          >
            <BookOpenCheck size={13} /> Document
          </Button>
        )}
      </div>
      {((canEdit && checked && d.agent_answer) || canAsk) && (
        <div className="inline-flex items-center gap-0.5 shrink-0">
          {canEdit && checked && d.agent_answer && (
            <Button
              size="icon"
              variant="ghost"
              title="Use agent's answer"
              aria-label="Use agent's answer"
              disabled={saving || justChanged}
              onClick={() => void submitChange("withdraw")}
            >
              <RotateCcw size={14} />
            </Button>
          )}
          {canAsk && (
            <Button
              size="icon"
              variant="ghost"
              title="Ask again"
              aria-label="Ask again"
              disabled={rerunning || busy}
              onClick={() => void handleRerunCell()}
            >
              <RefreshCw size={14} className={cn((rerunning || busy) && "animate-spin")} />
            </Button>
          )}
        </div>
      )}
    </footer>
  );
}
