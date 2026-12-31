import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import { dateTime } from "@/lib/format/times";
import { VERDICT_LABELS } from "@/lib/verification/verification-labels";
import { type SendCheckView, type VerifiedClaim } from "@/lib/verification/verification-types";
import { Check } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import {
  VERIF_INLINE_FORM_CLS,
  VERIF_INLINE_INPUT_CLS,
  VERIF_INLINE_ACTIONS_CLS,
} from "../shared/verification-shared-constants";

type SendCheckClaimProps = {
  isPending: boolean;
  effectiveSpaceId: string;
  data: SendCheckView;
  acceptingN: number | null;
  setAcceptingN: Dispatch<SetStateAction<number | null>>;
  acceptReason: string;
  setAcceptReason: Dispatch<SetStateAction<string>>;
  busyN: number | null;
  handleAccept: (e: React.FormEvent, n: number) => Promise<void>;
  c: VerifiedClaim;
  needsDecision: boolean;
};
type ClaimHeaderProps = {
  isPending: boolean;
  data: SendCheckView;
  acceptingN: number | null;
  setAcceptingN: Dispatch<SetStateAction<number | null>>;
  setAcceptReason: Dispatch<SetStateAction<string>>;
  c: VerifiedClaim;
  needsDecision: boolean;
};

function ClaimHeader({
  isPending,
  data,
  acceptingN,
  setAcceptingN,
  setAcceptReason,
  c,
  needsDecision,
}: ClaimHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="lbl font-semibold">#{c.n}</span>
        <Badge
          variant={
            c.passes
              ? "success"
              : c.accepted_reason
                ? "accent"
                : c.verdict === "unsupported"
                  ? "destructive"
                  : "warning"
          }
        >
          {c.accepted_reason ? "Accepted with reason" : VERDICT_LABELS[c.verdict]}
        </Badge>
      </div>

      {needsDecision && isPending && data.can_decide && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setAcceptingN(acceptingN === c.n ? null : c.n);
            setAcceptReason("");
          }}
        >
          <Check size={11} />
          Accept with reason
        </Button>
      )}
    </div>
  );
}

export function SendCheckClaim({
  isPending,
  effectiveSpaceId,
  data,
  acceptingN,
  setAcceptingN,
  acceptReason,
  setAcceptReason,
  busyN,
  handleAccept,
  c,
  needsDecision,
}: SendCheckClaimProps) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[7px] border border-[var(--line)] bg-[var(--card)] px-2.5 py-2">
      <ClaimHeader
        isPending={isPending}
        data={data}
        acceptingN={acceptingN}
        setAcceptingN={setAcceptingN}
        setAcceptReason={setAcceptReason}
        c={c}
        needsDecision={needsDecision}
      />

      <div className="text-[12.5px] leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">{c.text}</div>
      {c.note && <div className="text-[12px] leading-[1.45] text-[var(--soft)]">{c.note}</div>}

      {c.evidence && c.evidence.length > 0 && effectiveSpaceId && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {c.evidence.map((ev, idx) => (
            <EvidenceLink
              key={`${ev.server}:${ev.object_ref}:${idx}`}
              evidence={ev}
              context={{ spaceId: effectiveSpaceId }}
            />
          ))}
        </div>
      )}

      {c.accepted_reason && (
        <div className="lbl text-[var(--ok-ink)]">
          Accepted by <strong>{c.accepted_by_name || c.accepted_by}</strong>
          {c.accepted_at ? ` (${dateTime(c.accepted_at)})` : ""}: “{c.accepted_reason}”
        </div>
      )}

      {acceptingN === c.n && (
        <form className={VERIF_INLINE_FORM_CLS} onSubmit={(e) => void handleAccept(e, c.n)}>
          <input
            className={VERIF_INLINE_INPUT_CLS}
            required
            minLength={3}
            maxLength={1000}
            value={acceptReason}
            onChange={(e) => setAcceptReason(e.target.value)}
            placeholder="Written reason for letting this claim through (recorded in audit log)…"
            aria-label={`Written reason to accept claim ${c.n}`}
          />
          <div className={VERIF_INLINE_ACTIONS_CLS}>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAcceptingN(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="accent"
              disabled={acceptReason.trim().length < 3 || busyN !== null}
            >
              {busyN === c.n ? "Saving…" : "Record acceptance"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
