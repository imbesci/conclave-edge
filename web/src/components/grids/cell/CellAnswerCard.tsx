import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { Button } from "@/components/ui/Button";
import type { CellProofInfo } from "@/lib/grids/grid-review";
import { ANSWER_TYPE_LABELS } from "@/lib/grids/flag-rules";
import type { GridAnswerRecord, GridCellDetail } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronDown, ChevronRight, Flag, RefreshCw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ProofBadge } from "../shared/ProofBadge";
import { SPOTLIGHT_TONE } from "../shared/grid-styles";
import { useCellAnswerState } from "./useCellAnswerState";

type CellAnswerCardProps = {
  d: GridCellDetail;
  handleReadFileAgain: () => Promise<void>;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  cellAnswerState: ReturnType<typeof useCellAnswerState>;
  proof: CellProofInfo;
  reasons: string[];
};
type AnswerProofRowProps = {
  d: GridCellDetail;
  proof: CellProofInfo;
  answer: GridAnswerRecord | null | undefined;
};

function AnswerProofRow({ d, proof, answer }: AnswerProofRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 flex-wrap">
      {proof.label ? (
        <ProofBadge tone={proof.tone} label={proof.label} answerKind={answer?.kind} />
      ) : (
        <span className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
          In this cell
        </span>
      )}
      <span className="text-[11px] text-[var(--muted-text)] font-medium">
        {ANSWER_TYPE_LABELS[d.column.answer_type]}
        {d.column.unit ? ` · ${d.column.unit}` : ""}
      </span>
    </div>
  );
}

type AnswerValueProps = { d: GridCellDetail; answer: GridAnswerRecord; busy: boolean };

function AnswerValue({ d, answer, busy }: AnswerValueProps) {
  return (
    <>
      <div
        className={cn(
          "whitespace-pre-wrap [overflow-wrap:anywhere] tracking-[-0.012em]",
          !answer.stated
            ? "text-[15px] font-medium italic text-[var(--muted-text)] leading-[1.32]"
            : "text-lg leading-[1.32] font-[620] text-[var(--text)]",
          d.column.answer_type === "number" && answer.stated && "tabular-nums",
        )}
      >
        {answer.display}
      </div>
      {busy && (
        <div className="lbl inline-flex items-center gap-1.5">
          <MatrixLoader size={11} active />
          <ShimmerText active>Re-reading this document…</ShimmerText>
        </div>
      )}
    </>
  );
}

type AnswerWarningProps = { d: GridCellDetail };

function AnswerWarning({ d }: AnswerWarningProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-[7px] px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border",
        d.flag === "check" || d.error
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
      )}
    >
      {d.flag === "check" || d.error ? (
        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
      ) : (
        <Flag size={13} className="shrink-0 mt-0.5" />
      )}
      <span>{d.error || d.flag_reason || "Flagged for review"}</span>
    </div>
  );
}

type AnswerNotesToggleProps = {
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  reasons: string[];
};

function AnswerNotesToggle({ showNotes, setShowNotes, proof, reasons }: AnswerNotesToggleProps) {
  return (
    <div>
      <button
        type="button"
        className="inline-flex items-center gap-[5px] py-0.5 border-0 bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-semibold cursor-pointer hover:text-[var(--text)]"
        aria-expanded={showNotes}
        onClick={() => setShowNotes((v) => !v)}
      >
        {showNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        {proof.tone === "verified" ? "Why verified" : "Check notes"} ({reasons.length})
      </button>
      {showNotes && (
        <div className="mt-1.5 flex flex-col gap-1 px-2.5 py-2 rounded-lg border border-[var(--line)] bg-[var(--card)] text-xs leading-normal text-[var(--soft)]">
          {reasons.map((r, i) => (
            <div key={i}>{r}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CellAnswerCard({
  d,
  handleReadFileAgain,
  showNotes,
  setShowNotes,
  cellAnswerState,
  proof,
  reasons,
}: CellAnswerCardProps) {
  const { answer, isCorrected, busy, showFindingUpfront } = cellAnswerState;

  return (
    <div
      className={cn(
        "p-3 rounded-xl border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)] flex flex-col gap-[9px]",
        SPOTLIGHT_TONE[proof.tone],
      )}
    >
      <AnswerProofRow d={d} proof={proof} answer={answer} />

      {answer ? (
        <AnswerValue d={d} answer={answer} busy={busy} />
      ) : (
        !d.error && (
          <div className="lbl">
            {d.state === "queued"
              ? "Queued — waiting to be read."
              : d.state === "running"
                ? "Reading this document now…"
                : d.state === "cancelled"
                  ? "Stopped before answering."
                  : "No answer yet."}
          </div>
        )
      )}

      <div className="text-[12.5px] leading-[1.48] text-[var(--muted-text)]">
        {d.column.question}
        {d.column.guidance && <span className="opacity-85"> · {d.column.guidance}</span>}
      </div>

      {(d.flag || d.error) && <AnswerWarning d={d} />}

      {d.file.state === "failed" && (
        <div className="flex flex-col items-start gap-2 px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]">
          <span>File couldn&apos;t be read: {d.file.error}</span>
          <Button size="sm" variant="outline" onClick={() => void handleReadFileAgain()}>
            <RefreshCw size={12} /> Read file again
          </Button>
        </div>
      )}

      {d.file.notice && (
        <div className="flex items-start gap-[7px] px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]">
          {d.file.notice}
        </div>
      )}

      {answer?.reason && (
        <div className="text-xs leading-[1.45] text-[var(--soft)]">Note: {answer.reason}</div>
      )}

      {isCorrected && d.agent_answer && (
        <div className="text-xs leading-[1.45] text-[var(--soft)]">
          Original agent answer: <strong>{d.agent_answer.display}</strong>
        </div>
      )}

      {reasons.length > 0 &&
        (showFindingUpfront ? (
          <div className="flex flex-col gap-1 px-2.5 py-2 rounded-lg border border-[var(--line)] bg-[var(--card)] text-xs leading-normal text-[var(--soft)]">
            {reasons.map((r, i) => (
              <div key={i}>{r}</div>
            ))}
          </div>
        ) : (
          <AnswerNotesToggle
            showNotes={showNotes}
            setShowNotes={setShowNotes}
            proof={proof}
            reasons={reasons}
          />
        ))}
    </div>
  );
}
