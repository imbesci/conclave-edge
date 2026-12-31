import type { CellProofInfo } from "@/lib/grids/grid-review";
import type { GridColumn, GridCellDetail, GridAnswerRecord } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronDown, ChevronRight, Flag } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ProofBadge } from "../shared/ProofBadge";
import { SPOTLIGHT_TONE } from "../shared/grid-styles";
import { useCellAnswer } from "../cell/useCellAnswer";

type AnswerCardProps = {
  column: GridColumn;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answer: GridAnswerRecord | null;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  showReasonsUpfront: boolean;
  reasons: string[];
};
type AnswerCheckNoticeProps = { detail: GridCellDetail };

function AnswerCheckNotice({ detail }: AnswerCheckNoticeProps) {
  return (
    <div
      className={cn(
        "flex gap-2 px-[11px] py-[9px] border rounded-[9px] text-[12.5px] leading-[1.45]",
        detail.flag === "check" || detail.error
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
      )}
    >
      {detail.flag === "check" || detail.error ? (
        <AlertTriangle size={13} className="flex-none mt-[3px]" />
      ) : (
        <Flag size={13} className="flex-none mt-[3px]" />
      )}
      <span>{detail.error || detail.flag_reason || "Flagged for review"}</span>
    </div>
  );
}

type AnswerDetailsToggleProps = {
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  reasons: string[];
};

function AnswerDetailsToggle({ showNotes, setShowNotes, proof, reasons }: AnswerDetailsToggleProps) {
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
        <ul className="mt-1.5 mb-0 pl-4 list-disc text-[var(--muted-text)] text-[12.5px] leading-normal">
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AnswerCard({
  column,
  state,
  detail,
  answer,
  showNotes,
  setShowNotes,
  proof,
  showReasonsUpfront,
  reasons,
}: AnswerCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 px-3 py-[11px] rounded-[11px] border border-[var(--line)] bg-[var(--card)]",
        SPOTLIGHT_TONE[proof.tone],
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
          In this cell
        </span>
        <ProofBadge tone={proof.tone} label={proof.label} answerKind={answer?.kind} />
      </div>

      {answer ? (
        <div
          className={cn(
            "whitespace-pre-wrap [overflow-wrap:anywhere] tracking-[-0.015em]",
            !answer.stated
              ? "text-base font-medium italic text-[var(--muted-text)] leading-[1.28]"
              : "text-xl leading-[1.28] font-[620]",
            column.answer_type === "number" && answer.stated && "tabular-nums",
          )}
        >
          {answer.display}
        </div>
      ) : (
        !detail.error && (
          <div className="lbl">
            {detail.state === "queued"
              ? "Waiting to be read."
              : detail.state === "running"
                ? "Reading this document now…"
                : "No answer yet."}
          </div>
        )
      )}

      <p className="m-0 text-[12.5px] leading-[1.48] text-[var(--muted-text)]">{column.question}</p>

      {(detail.flag || detail.error) && <AnswerCheckNotice detail={detail} />}
      {detail.file.state === "failed" && (
        <div className="flex gap-2 px-[11px] py-[9px] border rounded-[9px] text-[12.5px] leading-[1.45] border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]">
          <AlertTriangle size={13} className="flex-none mt-[3px]" />
          <span>
            The file couldn&apos;t be read: {detail.file.error}{" "}
            <button type="button" className="link-btn" onClick={() => void state.handleReadFileAgain()}>
              Read it again
            </button>
          </span>
        </div>
      )}
      {detail.file.notice && <div className="lbl">{detail.file.notice}</div>}
      {answer?.reason && <div className="lbl">Note: {answer.reason}</div>}
      {answer?.kind === "correction" && detail.agent_answer && (
        <div className="lbl">The agent answered: {detail.agent_answer.display}</div>
      )}
      {reasons.length > 0 &&
        (showReasonsUpfront ? (
          <ul className="m-0 pl-4 list-disc text-[var(--muted-text)] text-[12.5px] leading-normal">
            {reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        ) : (
          <AnswerDetailsToggle
            showNotes={showNotes}
            setShowNotes={setShowNotes}
            proof={proof}
            reasons={reasons}
          />
        ))}
    </div>
  );
}
