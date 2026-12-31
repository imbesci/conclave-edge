import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { MatrixLoader, ShimmerText } from "@/components/affectui/thinking-state";
import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import { startVisibleInterval } from "@/lib/visibility-poll";
import { verificationApi, VERDICT_LABELS, type SendCheckView, type VerifiedClaim } from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import {
  VERIF_INLINE_ACTIONS_CLS,
  VERIF_INLINE_FORM_CLS,
  VERIF_INLINE_INPUT_CLS,
} from "./verification-shared";

const sendCheckListeners = new Map<string, Set<(next: SendCheckView) => void>>();

function notifySendCheck(kind: "approval" | "release", subjectId: string, next: SendCheckView) {
  const listeners = sendCheckListeners.get(`${kind}:${subjectId}`);
  if (!listeners) return;
  for (const fn of listeners) fn(next);
}

type UseSendCheckOptions = {
  kind: "approval" | "release";
  subjectId: string;
  isPending: boolean;
  onBlockingChange: ((blocked: boolean, reason?: string) => void) | undefined;
  applicable: boolean;
};

function useSendCheck({ kind, subjectId, isPending, onBlockingChange, applicable }: UseSendCheckOptions) {
  const onBlockingRef = useRef(onBlockingChange);
  onBlockingRef.current = onBlockingChange;
  const [data, setData] = useState<SendCheckView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const applyView = useCallback((res: SendCheckView) => {
    setData(res);
    setError(null);
    const blocked = Boolean(res.required && res.state !== "passed");
    onBlockingRef.current?.(blocked, blocked ? res.message : undefined);
    if (res.state === "needs_look") setExpanded(true);
  }, []);
  const load = useCallback(async () => {
    if (!applicable || !subjectId) return;
    try {
      const res = await verificationApi.getSendCheck(kind, subjectId);
      applyView(res);
    } catch (err: any) {
      if (err?.status === 404) {
        setData(null);
        setError(null);
        onBlockingRef.current?.(false);
      } else {
        const msg = (err as Error).message || "Could not load source check status";
        setError(msg);
        onBlockingRef.current?.(true, msg);
      }
    }
  }, [applicable, kind, subjectId, applyView]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!applicable || !subjectId) return;
    const key = `${kind}:${subjectId}`;
    let set = sendCheckListeners.get(key);
    if (!set) {
      set = new Set();
      sendCheckListeners.set(key, set);
    }
    set.add(applyView);
    return () => {
      set?.delete(applyView);
      if (set && set.size === 0) sendCheckListeners.delete(key);
    };
  }, [applicable, kind, subjectId, applyView]);
  useEffect(() => {
    if (!applicable || !isPending || data?.state !== "waiting") return;
    return startVisibleInterval(() => void load(), 2500);
  }, [applicable, isPending, data?.state, load]);
  return { data, error, expanded, setExpanded, applyView, load };
}

type SendCheckHeaderProps = {
  isPending: boolean;
  data: SendCheckView;
  expanded: boolean;
  setExpanded: Dispatch<SetStateAction<boolean>>;
  retrying: boolean;
  claims: VerifiedClaim[];
  total: number;
  passed: number;
  acceptedCount: number;
  openFailing: VerifiedClaim[];
  handleRetry: () => Promise<void>;
};

function SendCheckHeader({
  isPending,
  data,
  expanded,
  setExpanded,
  retrying,
  claims,
  total,
  passed,
  acceptedCount,
  openFailing,
  handleRetry,
}: SendCheckHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        {data.state === "waiting" && <MatrixLoader size={13} active />}
        {data.state === "passed" && <CheckCircle2 size={13} className="text-[var(--ok)]" />}
        {data.state === "needs_look" && <AlertTriangle size={13} className="text-[var(--warn-ink)]" />}
        {data.state === "failed" && <AlertCircle size={13} className="text-[var(--alert-ink)]" />}

        <strong>
          {data.state === "waiting" ? (
            <ShimmerText active>Checking sources before approval…</ShimmerText>
          ) : data.state === "passed" ? (
            total === 0 ? (
              "Source check passed (no figures to check)"
            ) : acceptedCount > 0 ? (
              `${passed} of ${total} claims verified, ${acceptedCount} accepted with reason`
            ) : (
              `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`
            )
          ) : data.state === "needs_look" ? (
            `${passed} of ${total} verified — ${openFailing.length} need${openFailing.length === 1 ? "s" : ""} a look`
          ) : (
            "Source check blocked"
          )}
        </strong>
      </div>

      <div className="flex items-center gap-1.5">
        {data.state === "failed" && isPending && (
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleRetry()}>
            <RotateCcw size={11} />
            {retrying ? "Starting…" : "Try again"}
          </Button>
        )}
        {claims.length > 0 && (
          <button
            type="button"
            className="link-btn inline-flex items-center gap-[3px] whitespace-nowrap"
            onClick={() => setExpanded((o) => !o)}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {expanded ? "Hide claims" : `View ${claims.length} claim${claims.length === 1 ? "" : "s"}`}
          </button>
        )}
      </div>
    </div>
  );
}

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

function SendCheckClaim({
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
