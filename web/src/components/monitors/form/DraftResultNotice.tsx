import { Button } from "@/components/ui/Button";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { RefObject } from "react";
import { useMonitorDrafting } from "./hooks/useMonitorDrafting";

type DraftResultNoticeProps = {
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  monitorDrafting: ReturnType<typeof useMonitorDrafting>;
};

export function DraftResultNotice({ userTouchedRef, spaceId, monitorDrafting }: DraftResultNoticeProps) {
  const { draft, draftError, applyProposal } = monitorDrafting;

  return (
    <div
      className="rounded-[10px] border border-[var(--accent-line)] bg-[var(--accent-bg)] px-[13px] py-[11px] text-[12.5px] text-[var(--accent-ink)]"
      role="status"
    >
      {draftError ? (
        <div>{draftError}</div>
      ) : draft?.status === "ready" ? (
        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span>
              <strong>Suggested setup ready.</strong> Review the figures and conditions below before saving.
            </span>
            {draft.proposal && userTouchedRef.current && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => draft.proposal && applyProposal(draft.proposal)}
              >
                Apply suggestion
              </Button>
            )}
          </div>
          {draft.problem && <div className="mt-1">{draft.problem}</div>}
          {draft.readings.some((r) => r.status === "value") && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.readings
                .filter((r) => r.status === "value")
                .map((r, i) => (
                  <span
                    key={`${r.subject}-${r.figure}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-line)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--text)]"
                  >
                    <span className="text-[var(--muted-text)]">
                      {r.subject}: {r.figure}
                    </span>
                    <span className="font-semibold tabular-nums">{r.shown}</span>
                    {r.evidence && <EvidenceLink evidence={r.evidence} context={{ spaceId }} />}
                  </span>
                ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
