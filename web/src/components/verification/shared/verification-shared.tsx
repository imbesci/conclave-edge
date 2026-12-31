import { useEffect, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/interface/confirm";
import { verificationApi } from "@/lib/verification/verification-api";
import { type AnswerVerification, type VerifiedClaim } from "@/lib/verification/verification-types";

export function useVerificationActions(opts: {
  messageId: string;
  state: AnswerVerification | undefined;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
  onCheckStarted?: () => void;
}) {
  const { messageId, state, startCheck, updateLocal, onCheckStarted } = opts;
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveNote, setApproveNote] = useState("");
  const [approvalsExpanded, setApprovalsExpanded] = useState(false);
  const [reportingClaim, setReportingClaim] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState("");
  useEffect(() => {
    setApproveOpen(false);
    setApproveNote("");
    setApprovalsExpanded(false);
    setReportingClaim(null);
    setReportReason("");
  }, [messageId]);
  const [startingCheck, setStartingCheck] = useState(false);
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
  const [approving, setApproving] = useState(false);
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
  const [submittingReport, setSubmittingReport] = useState(false);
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
