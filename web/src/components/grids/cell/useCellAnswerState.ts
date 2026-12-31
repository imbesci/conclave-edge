import { describeCellProof } from "@/lib/grids/grid-review";
import type { GridCellDetail } from "@/lib/grids/grid-types";
import { typingInField } from "@/lib/format/typing-in-field";
import { type Dispatch, type SetStateAction, useRef, useEffect } from "react";

export function useCellAnswerState(
  onClose: () => void,
  d: GridCellDetail | null,
  editing: boolean,
  setEditing: Dispatch<SetStateAction<boolean>>,
) {
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 899px)").matches) {
      asideRef.current?.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (
        document.querySelector(
          '.evidence-panel, .overlay, [role="dialog"], [role="alertdialog"], [data-testid="conclave-confirm"]',
        )
      )
        return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      if (editing) setEditing(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, setEditing, onClose]);
  const formWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing) return;
    const el = formWrapRef.current;
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    el?.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, select")?.focus({
      preventScroll: true,
    });
  }, [editing]);
  const answer = d?.answer;
  const isCorrected = answer?.kind === "correction";
  const isConfirmed = answer?.kind === "confirmation";
  const checked = isCorrected || isConfirmed;
  const busy = d?.state === "queued" || d?.state === "running";
  const evidenceList = answer?.evidence?.length ? answer.evidence : (d?.agent_answer?.evidence ?? []);
  const hasMissingEvidence = evidenceList.some((e) => Boolean(e.missing));
  const checkFailed = Boolean(answer?.check_flag) || hasMissingEvidence;
  const proof = d
    ? describeCellProof({
        checkedByPerson: isCorrected ? "correction" : isConfirmed ? "confirmation" : "",
        createdByName: answer?.created_by_name,
        flag: d.flag,
        flagReason: d.flag_reason,
        error: d.error,
        state: d.state,
        confidence: answer?.confidence ?? null,
        stated: answer?.stated ?? null,
        hasAnswer: Boolean(answer),
        checkFailed,
        hasMissingEvidence,
      })
    : null;
  const showFindingUpfront = Boolean(
    d && (d.flag || d.error || hasMissingEvidence || proof?.tone === "warn" || proof?.tone === "alert"),
  );
  return {
    asideRef,
    formWrapRef,
    answer,
    isCorrected,
    checked,
    busy,
    evidenceList,
    proof,
    showFindingUpfront,
  };
}
