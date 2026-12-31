import { AlertCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useSpace } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import { verificationApi } from "@/lib/verification/verification-api";
import { type SendCheckView, type VerifiedClaim } from "@/lib/verification/verification-types";
import { Button } from "@/components/ui/Button";
import { sendCheckListeners } from "./send-check-constants";
import { useSendCheck } from "./useSendCheck";
import { SendCheckHeader } from "./SendCheckHeader";
import { SendCheckClaim } from "./SendCheckClaim";

function notifySendCheck(kind: "approval" | "release", subjectId: string, next: SendCheckView) {
  const listeners = sendCheckListeners.get(`${kind}:${subjectId}`);
  if (!listeners) return;
  for (const fn of listeners) fn(next);
}

export function SendCheckPanel({
  kind,
  subjectId,
  spaceId,
  tool,
  isPending,
  onBlockingChange,
}: {
  kind: "approval" | "release";
  subjectId: string;
  spaceId?: string;
  tool?: string;
  isPending: boolean;
  onBlockingChange?: (blocked: boolean, reason?: string) => void;
}) {
  const ctxSpace = useSpace();
  const effectiveSpaceId = spaceId || ctxSpace.spaceId;
  const applicable = kind === "release" || !tool || tool.startsWith("actions.");
  const { data, error, expanded, setExpanded, applyView, load } = useSendCheck({
    kind,
    subjectId,
    isPending,
    onBlockingChange,
    applicable,
  });
  const [acceptingN, setAcceptingN] = useState<number | null>(null);
  const [acceptReason, setAcceptReason] = useState("");
  const [busyN, setBusyN] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  if (!applicable) return null;
  if (error) {
    return (
      <div
        className="mt-2 flex flex-col gap-2 rounded-lg border border-[var(--alert-line)] bg-[var(--alert-bg)] px-3 py-2.5"
        role="alert"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12.5px]">
            <AlertCircle size={13} />
            <strong>Source check unavailable</strong>
          </span>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </div>
        <div className="lbl">{error}</div>
      </div>
    );
  }
  if (!data || !data.required) return null;
  const claims: VerifiedClaim[] = data.claims ?? [];
  const total = data.check?.total ?? claims.length;
  const passed = data.check?.passed ?? claims.filter((c) => c.passes).length;
  const acceptedCount = claims.filter((c) => !c.passes && c.accepted_reason).length;
  const openFailing = claims.filter((c) => !c.passes && !c.accepted_reason);
  const handleAccept = async (e: React.FormEvent, n: number) => {
    e.preventDefault();
    const clean = acceptReason.trim();
    if (clean.length < 3 || busyN !== null) return;
    setBusyN(n);
    try {
      const updated = await verificationApi.acceptSendClaim(kind, subjectId, n, clean);
      applyView(updated);
      notifySendCheck(kind, subjectId, updated);
      setAcceptingN(null);
      setAcceptReason("");
      toast.success("Claim exception recorded");
    } catch (err) {
      toast.error((err as Error).message || "Could not accept claim");
    } finally {
      setBusyN(null);
    }
  };
  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      const updated = await verificationApi.retrySendCheck(kind, subjectId);
      applyView(updated);
      notifySendCheck(kind, subjectId, updated);
      toast.success("Re-checking content against its sources");
    } catch (err) {
      toast.error((err as Error).message || "Could not restart check");
    } finally {
      setRetrying(false);
    }
  };
  const boxTone =
    data.state === "passed"
      ? "border-[var(--ok-line)] bg-[var(--ok-bg)]"
      : data.state === "needs_look"
        ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
        : data.state === "failed"
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)]"
          : "border-[var(--line)] bg-[var(--bg)]";
  return (
    <div
      className={cn("mt-2 flex flex-col gap-2 rounded-lg border px-3 py-2.5", boxTone)}
      data-testid={`conclave-send-check-${kind}`}
      role="region"
      aria-label="Pre-send source verification"
    >
      <SendCheckHeader
        isPending={isPending}
        data={data}
        expanded={expanded}
        setExpanded={setExpanded}
        retrying={retrying}
        claims={claims}
        total={total}
        passed={passed}
        acceptedCount={acceptedCount}
        openFailing={openFailing}
        handleRetry={handleRetry}
      />

      {data.message && <div className="text-[12.5px] text-[var(--soft)]">{data.message}</div>}

      {expanded && claims.length > 0 && (
        <div className="flex flex-col gap-2">
          {claims.map((c) => {
            const needsDecision = !c.passes && !c.accepted_reason;
            return (
              <SendCheckClaim
                key={c.n}
                isPending={isPending}
                effectiveSpaceId={effectiveSpaceId}
                data={data}
                acceptingN={acceptingN}
                setAcceptingN={setAcceptingN}
                acceptReason={acceptReason}
                setAcceptReason={setAcceptReason}
                busyN={busyN}
                handleAccept={handleAccept}
                c={c}
                needsDecision={needsDecision}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
