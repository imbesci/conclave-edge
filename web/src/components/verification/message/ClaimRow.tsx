import { Badge } from "@/components/ui/Badge";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { Message } from "@/lib/api";
import { cn } from "@/lib/utils";
import { VERDICT_LABELS } from "@/lib/verification/verification-labels";
import { type CitationReport, type VerifiedClaim } from "@/lib/verification/verification-types";
import { Flag } from "lucide-react";
import type { RefObject } from "react";
import { useVerificationActions } from "../shared/verification-shared";
import { ReportCitationForm } from "../shared/ReportCitationForm";
import { ClaimReportsList } from "../shared/ClaimReportsList";
import { verdictVariant } from "../shared/verification-shared-helpers";
import { ClaimCalculations } from "../shared/ClaimCalculations";

type ClaimRowProps = {
  message: Message;
  spaceId: string;
  closed: boolean | undefined;
  focusedClaim: number | null;
  actions: ReturnType<typeof useVerificationActions>;
  claimRefs: RefObject<Record<number, HTMLDivElement | null>>;
  reports: CitationReport[];
  c: VerifiedClaim;
  allowReport: boolean;
};
export function ClaimRow({
  message,
  spaceId,
  closed,
  focusedClaim,
  actions,
  claimRefs,
  reports,
  c,
  allowReport,
}: ClaimRowProps) {
  return (
    <div
      ref={(el) => {
        claimRefs.current[c.n] = el;
      }}
      className={cn(
        "flex flex-col gap-[5px] rounded-lg border px-2.5 py-2",
        c.passes
          ? "border-[var(--line)] bg-[var(--bg)]"
          : c.verdict === "unsupported"
            ? "border-[var(--alert-line)] bg-[var(--alert-bg)]"
            : c.verdict === "partial"
              ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
              : "border-[var(--line)] bg-[var(--bg)]",
        focusedClaim === c.n && "shadow-[0_0_0_2px_var(--brand-accent)]",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={c.passes ? "success" : verdictVariant(c.verdict)}>
            {VERDICT_LABELS[c.verdict]}
          </Badge>
          {c.context && <span className="text-[11px] font-medium text-[var(--muted-text)]">{c.context}</span>}
        </div>
        {allowReport && !closed && (
          <button
            type="button"
            className="verif-quiet-btn"
            onClick={() => {
              actions.setReportingClaim(actions.reportingClaim === c.n ? null : c.n);
              actions.setReportReason("");
            }}
          >
            <Flag size={11} />
            Report
          </button>
        )}
      </div>
      <div className="text-[12.5px] leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">{c.text}</div>
      {c.note && <div className="text-[12px] leading-[1.45] text-[var(--soft)]">{c.note}</div>}
      {c.passes && (
        <ClaimCalculations calculations={c.calculations} spaceId={spaceId} messageId={message.message_id} />
      )}
      {c.evidence && c.evidence.length > 0 && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {c.evidence.map((ev, idx) => (
            <EvidenceLink
              key={`${ev.server}:${ev.object_ref}:${idx}`}
              evidence={ev}
              context={{ spaceId, messageId: message.message_id }}
            />
          ))}
        </div>
      )}
      {allowReport && <ClaimReportsList reports={reports} claimN={c.n} />}
      {allowReport && actions.reportingClaim === c.n && (
        <ReportCitationForm
          claimN={c.n}
          reason={actions.reportReason}
          submitting={actions.submittingReport}
          onReasonChange={actions.setReportReason}
          onCancel={() => actions.setReportingClaim(null)}
          onSubmit={(e) => void actions.handleReportSubmit(e, c)}
        />
      )}
    </div>
  );
}
