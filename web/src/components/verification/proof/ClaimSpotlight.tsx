import { Badge } from "@/components/ui/Badge";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { Message } from "@/lib/api";
import { cn } from "@/lib/utils";
import { VERDICT_LABELS } from "@/lib/verification/verification-labels";
import { type VerifiedClaim, type CitationReport } from "@/lib/verification/verification-types";
import { Calculator, Flag, HelpCircle } from "lucide-react";
import { useVerificationActions } from "../shared/verification-shared";
import { ReportCitationForm } from "../shared/ReportCitationForm";
import { ClaimReportsList } from "../shared/ClaimReportsList";
import { verdictVariant, methodBadge, cleanClaimText } from "../shared/verification-shared-helpers";
import { ClaimCalculations } from "../shared/ClaimCalculations";

export const BLOCK_LBL_CLS = "text-[10.5px] font-[620] uppercase tracking-[0.03em] text-[var(--muted-text)]";
type ClaimSpotlightProps = {
  spaceId: string;
  closed: boolean | undefined;
  message: Message;
  actions: ReturnType<typeof useVerificationActions>;
  activeClaim: VerifiedClaim;
  reports: CitationReport[];
  spotlightTone: string;
};

type ClaimSpotlightHeaderProps = {
  closed: boolean | undefined;
  actions: ReturnType<typeof useVerificationActions>;
  activeClaim: VerifiedClaim;
};

function ClaimSpotlightHeader({ closed, actions, activeClaim }: ClaimSpotlightHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={activeClaim.waiting ? "outline" : verdictVariant(activeClaim.verdict)}>
          {activeClaim.waiting ? "Checking…" : VERDICT_LABELS[activeClaim.verdict]}
        </Badge>
        {methodBadge(activeClaim) && (
          <span className="text-[11px] font-medium text-[var(--muted-text)]">{methodBadge(activeClaim)}</span>
        )}
      </div>
      {!closed && !activeClaim.waiting && (
        <button
          type="button"
          className="verif-quiet-btn"
          title="Report bad citation"
          onClick={() => {
            actions.setReportingClaim(actions.reportingClaim === activeClaim.n ? null : activeClaim.n);
            actions.setReportReason("");
          }}
        >
          <Flag size={11} />
          Report
        </button>
      )}
    </div>
  );
}

export function ClaimSpotlight({
  spaceId,
  closed,
  message,
  actions,
  activeClaim,
  reports,
  spotlightTone,
}: ClaimSpotlightProps) {
  return (
    <div
      className={cn("flex flex-col gap-[11px] rounded-xl border p-3", spotlightTone)}
      data-testid="conclave-proof-spotlight"
    >
      <ClaimSpotlightHeader closed={closed} actions={actions} activeClaim={activeClaim} />

      <div className="flex flex-col gap-[5px]">
        <div className={BLOCK_LBL_CLS}>
          In this answer{activeClaim.context ? ` · ${activeClaim.context}` : ""}
        </div>
        <div className="text-[13px] font-medium leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">
          {cleanClaimText(activeClaim.text)}
        </div>
      </div>

      {activeClaim.note && (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-[7px] text-[12.5px] leading-[1.5] text-[var(--soft)]">
          {activeClaim.note}
        </div>
      )}

      {activeClaim.calculations && activeClaim.calculations.length > 0 && (
        <div className="flex flex-col gap-[5px]">
          <div className={cn(BLOCK_LBL_CLS, "inline-flex items-center gap-1")}>
            <Calculator size={11} />
            Math check
          </div>
          <ClaimCalculations
            calculations={activeClaim.calculations}
            spaceId={spaceId}
            messageId={message.message_id}
            detailed
          />
        </div>
      )}

      {activeClaim.evidence && activeClaim.evidence.length > 0 ? (
        <div className="flex flex-col gap-[5px]">
          <div className={BLOCK_LBL_CLS}>What the source says</div>
          <div className="flex flex-col gap-[7px]">
            {activeClaim.evidence.map((ev, idx) => (
              <div
                key={`${ev.server}:${ev.object_ref}:${idx}`}
                className="flex flex-col gap-[7px] rounded-[10px] border border-[var(--line)] border-l-2 border-l-[var(--brand-accent)] bg-[var(--card)] px-[11px] py-[9px]"
              >
                {ev.quote && (
                  <blockquote className="m-0 text-[12.5px] leading-[1.52] text-[var(--text)] [overflow-wrap:anywhere]">
                    “{ev.quote}”
                  </blockquote>
                )}
                <div className="flex items-center justify-end">
                  <EvidenceLink evidence={ev} context={{ spaceId, messageId: message.message_id }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : !activeClaim.waiting && activeClaim.calculations.length === 0 ? (
        <div className="flex items-center gap-[7px] rounded-lg border border-dashed border-[var(--line-strong)] bg-[var(--card)] px-2 py-1.5 text-[12px] text-[var(--muted-text)]">
          <HelpCircle size={12} className="shrink-0" />
          <span>No matching source passage was found for this statement.</span>
        </div>
      ) : null}

      <ClaimReportsList reports={reports} claimN={activeClaim.n} />

      {actions.reportingClaim === activeClaim.n && (
        <ReportCitationForm
          claimN={activeClaim.n}
          reason={actions.reportReason}
          submitting={actions.submittingReport}
          onReasonChange={actions.setReportReason}
          onCancel={() => actions.setReportingClaim(null)}
          onSubmit={(e) => void actions.handleReportSubmit(e, activeClaim)}
        />
      )}
    </div>
  );
}
