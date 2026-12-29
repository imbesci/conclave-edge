import { Stamp } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { cn, dateTime } from "@/lib/utils";
import {
  verificationApi,
  type AnswerVerification,
  type CitationReport,
  type ClaimVerdict,
  type DeskApproval,
  type VerifiedClaim,
} from "@/lib/verification";
import { Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";

export const VERIF_INLINE_FORM_CLS =
  "flex flex-col gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2";
export const VERIF_INLINE_INPUT_CLS =
  "h-[30px] w-full rounded-md border border-[var(--input)] bg-[var(--card)] px-[9px] font-[inherit] text-[12.5px] text-[var(--text)]";
export const VERIF_INLINE_ACTIONS_CLS = "flex flex-wrap items-center justify-end gap-1.5";
export const VERIF_CALC_BOX_CLS =
  "flex flex-col gap-1 rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-1.5 text-[12px]";
export const VERIF_TRIGGER_BASE =
  "inline-flex h-6 max-sm:h-[29px] [@media(pointer:coarse)]:h-[29px] max-w-full cursor-pointer items-center gap-[5px] rounded-full border border-[var(--line)] bg-transparent pr-2 pl-[7px] max-sm:px-2.5 text-[11.5px] font-[540] leading-none text-[var(--soft)] transition-[border-color,background-color,color] duration-150 hover:border-[var(--brand-accent)] hover:brightness-[0.97] focus-visible:border-[var(--brand-accent)]";
export const VERIF_SIGNOFF_PILL_CLS =
  "inline-flex max-w-full cursor-pointer items-center gap-[5px] rounded-full border border-[var(--ok-line)] bg-[var(--ok-bg)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ok-ink)]";

export function verdictVariant(
  verdict: ClaimVerdict,
): "success" | "warning" | "destructive" | "secondary" {
  if (verdict === "supported" || verdict === "calculated") return "success";
  if (verdict === "partial") return "warning";
  if (verdict === "unsupported") return "destructive";
  return "secondary";
}

export function scoreLabel(passed: number, total: number): string {
  const flagged = total - passed;
  if (flagged <= 0) return `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`;
  return `${passed} of ${total} verified, ${flagged} need${flagged === 1 ? "s" : ""} a look`;
}

export function cleanClaimText(raw: string): string {
  const cleaned = raw
    .replace(
      /\s*[([](?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+)(?:\s*,\s*(?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+))*[)\]]/gi,
      "",
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || raw.trim();
}

export function methodBadge(claim: VerifiedClaim): string | null {
  if (claim.verdict === "calculated" || claim.calculations.length > 0) return "Formula verified";
  if (claim.method === "rule" && claim.passes) return "Direct match";
  if (claim.method === "agent" && claim.passes) return "Verified against source";
  if (claim.verdict === "unchecked") return "Not machine-checked";
  return null;
}

/** Shared desk-approval, citation-report, and re-check state/handlers for MessageVerification & ProofDrawer. */
export function useVerificationActions(opts: {
  messageId: string;
  state: AnswerVerification | undefined;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
  onCheckStarted?: () => void;
}) {
  const { messageId, state, startCheck, updateLocal, onCheckStarted } = opts;
  const [startingCheck, setStartingCheck] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveNote, setApproveNote] = useState("");
  const [approving, setApproving] = useState(false);
  const [approvalsExpanded, setApprovalsExpanded] = useState(false);
  const [reportingClaim, setReportingClaim] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    setApproveOpen(false);
    setApproveNote("");
    setApprovalsExpanded(false);
    setReportingClaim(null);
    setReportReason("");
  }, [messageId]);

  const handleCheckNow = async () => {
    if (startingCheck) return;
    setStartingCheck(true);
    try {
      await startCheck();
      onCheckStarted?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not start answer check");
    } finally {
      setStartingCheck(false);
    }
  };

  const handleDeskApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (approving || !state) return;
    setApproving(true);
    try {
      const res = await verificationApi.deskApprove("message", messageId, approveNote.trim());
      updateLocal({ ...state, approvals: res.approvals });
      setApproveNote("");
      setApproveOpen(false);
      toast.success("Marked as desk-approved");
    } catch (err) {
      toast.error((err as Error).message || "Could not mark as desk-approved");
    } finally {
      setApproving(false);
    }
  };

  const handleWithdraw = async (deskApprovalId: string) => {
    if (
      !state ||
      !(await confirmDialog({
        title: "Withdraw your desk approval?",
        body: "This answer will no longer show your approval.",
        confirm: "Withdraw",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await verificationApi.withdrawDeskApproval(deskApprovalId);
      updateLocal({
        ...state,
        approvals: (state.approvals ?? []).filter((a) => a.desk_approval_id !== deskApprovalId),
      });
      toast.success("Desk approval withdrawn");
    } catch (err) {
      toast.error((err as Error).message || "Could not withdraw desk approval");
    }
  };

  const handleReportSubmit = async (e: React.FormEvent, claim: VerifiedClaim) => {
    e.preventDefault();
    const cleanReason = reportReason.trim();
    if (!state || cleanReason.length < 3 || submittingReport) return;
    setSubmittingReport(true);
    try {
      const res = await verificationApi.reportCitation({
        message_id: messageId,
        claim_n: claim.n,
        reason: cleanReason,
        evidence: claim.evidence[0],
      });
      updateLocal({ ...state, reports: res.reports });
      setReportingClaim(null);
      setReportReason("");
      toast.success("Bad citation reported");
    } catch (err) {
      toast.error((err as Error).message || "Could not submit report");
    } finally {
      setSubmittingReport(false);
    }
  };

  return {
    startingCheck,
    approveOpen,
    setApproveOpen,
    approveNote,
    setApproveNote,
    approving,
    approvalsExpanded,
    setApprovalsExpanded,
    reportingClaim,
    setReportingClaim,
    reportReason,
    setReportReason,
    submittingReport,
    handleCheckNow,
    handleDeskApprove,
    handleWithdraw,
    handleReportSubmit,
  };
}

export function DeskSignoffPill({
  approvals,
  expanded,
  onClick,
}: {
  approvals: DeskApproval[];
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={VERIF_SIGNOFF_PILL_CLS} aria-expanded={expanded} onClick={onClick}>
      <Stamp size={11} />
      <span>
        Desk-approved by {approvals[0]!.approved_by_name}
        {approvals.length > 1 ? ` +${approvals.length - 1}` : ""}
      </span>
    </button>
  );
}

export function DeskApprovalsList({
  approvals,
  closed,
  className,
  onWithdraw,
}: {
  approvals: DeskApproval[];
  closed?: boolean;
  className?: string;
  onWithdraw: (deskApprovalId: string) => void;
}) {
  return (
    <div className={cn(VERIF_INLINE_FORM_CLS, className)}>
      {approvals.map((a) => (
        <div key={a.desk_approval_id} className="flex flex-wrap items-start justify-between gap-2">
          <div className="text-[12px]">
            <strong>{a.approved_by_name}</strong> <span className="lbl">{dateTime(a.created_at)}</span>
            {a.note && <div className="mt-0.5 text-[var(--soft)]">{a.note}</div>}
          </div>
          {a.mine && !closed && (
            <Button size="sm" variant="ghost" onClick={() => onWithdraw(a.desk_approval_id)}>
              Withdraw
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

export function DeskApproveForm({
  inputId,
  label,
  placeholder,
  note,
  approving,
  className,
  onNoteChange,
  onCancel,
  onSubmit,
}: {
  inputId: string;
  label: string;
  placeholder: string;
  note: string;
  approving: boolean;
  className?: string;
  onNoteChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form className={cn(VERIF_INLINE_FORM_CLS, className)} onSubmit={onSubmit}>
      <label className="lbl" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        className={VERIF_INLINE_INPUT_CLS}
        value={note}
        maxLength={500}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder={placeholder}
      />
      <div className={VERIF_INLINE_ACTIONS_CLS}>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={approving}>
          <Stamp size={12} />
          {approving ? "Saving…" : "Desk-approve"}
        </Button>
      </div>
    </form>
  );
}

export function ClaimReportsList({ reports, claimN }: { reports: CitationReport[]; claimN: number }) {
  const matched = reports.filter((r) => r.claim_n === claimN);
  if (matched.length === 0) return null;
  return (
    <div className="lbl text-[var(--warn-ink)]">
      {matched.map((r) => (
        <div key={r.report_id}>
          Reported by {r.reported_by_name}: “{r.reason}”
        </div>
      ))}
    </div>
  );
}

export function ReportCitationForm({
  claimN,
  reason,
  submitting,
  onReasonChange,
  onCancel,
  onSubmit,
}: {
  claimN: number;
  reason: string;
  submitting: boolean;
  onReasonChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form className={VERIF_INLINE_FORM_CLS} onSubmit={onSubmit}>
      <input
        className={VERIF_INLINE_INPUT_CLS}
        required
        minLength={3}
        maxLength={1000}
        value={reason}
        onChange={(e) => onReasonChange(e.target.value)}
        placeholder="Say what is wrong with this citation…"
        aria-label={`Reason citation on claim ${claimN} is wrong`}
      />
      <div className={VERIF_INLINE_ACTIONS_CLS}>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={reason.trim().length < 3 || submitting}>
          {submitting ? "Submitting…" : "Submit report"}
        </Button>
      </div>
    </form>
  );
}

export function ClaimCalculations({
  calculations,
  spaceId,
  messageId,
  detailed = false,
}: {
  calculations: VerifiedClaim["calculations"];
  spaceId: string;
  messageId: string;
  detailed?: boolean;
}) {
  if (!calculations?.length) return null;
  return (
    <div className={VERIF_CALC_BOX_CLS}>
      {calculations.map((calc, idx) => (
        <div key={idx} className={detailed ? "flex flex-col gap-1.5" : undefined}>
          <div className="font-mono text-[11.5px] text-[var(--text)]">
            {calc.expression}
            {calc.result !== undefined ? ` = ${calc.result}` : ""}
          </div>
          {detailed && calc.inputs.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              {calc.inputs.map((inp, iIdx) => (
                <div
                  key={iIdx}
                  className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] py-[3px] text-[12px] first:border-t-0 first:pt-0"
                >
                  <span>
                    <span className="lbl">{inp.name}:</span> <strong>{inp.value}</strong>
                  </span>
                  {inp.evidence && (
                    <EvidenceLink evidence={inp.evidence} context={{ spaceId, messageId }} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
