import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import {
  verificationApi,
  VERDICT_LABELS,
  type SendCheckView,
  type VerifiedClaim,
} from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import "./verification.css";

const sendCheckListeners = new Map<string, Set<(next: SendCheckView) => void>>();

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
  const applicable =
    kind === "release" || !tool || tool.startsWith("actions.");
  const [data, setData] = useState<SendCheckView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [acceptingN, setAcceptingN] = useState<number | null>(null);
  const [acceptReason, setAcceptReason] = useState("");
  const [busyN, setBusyN] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);

  const onBlockingRef = useRef(onBlockingChange);
  onBlockingRef.current = onBlockingChange;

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

  // Keep sibling panels for the same approval/release (e.g. room feed + SpaceAside) in sync.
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
    const timer = window.setInterval(() => void load(), 2500);
    return () => window.clearInterval(timer);
  }, [applicable, isPending, data?.state, load]);

  if (!applicable) return null;

  if (error) {
    return (
      <div className="verif-gate-box is-failed" role="alert">
        <div className="verif-gate-head">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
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
      ? "is-passed"
      : data.state === "needs_look"
        ? "is-needs-look"
        : data.state === "failed"
          ? "is-failed"
          : "";

  return (
    <div
      className={cn("verif-gate-box", boxTone)}
      data-testid={`conclave-send-check-${kind}`}
      role="region"
      aria-label="Pre-send source verification"
    >
      <div className="verif-gate-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 12.5 }}>
          {data.state === "waiting" && <Loader2 size={13} className="animate-spin" />}
          {data.state === "passed" && <CheckCircle2 size={13} style={{ color: "var(--ok)" }} />}
          {data.state === "needs_look" && <AlertTriangle size={13} style={{ color: "var(--warn-ink)" }} />}
          {data.state === "failed" && <AlertCircle size={13} style={{ color: "var(--alert-ink)" }} />}

          <strong>
            {data.state === "waiting"
              ? "Checking sources before approval…"
              : data.state === "passed"
                ? total === 0
                  ? "Source check passed (no figures to check)"
                  : acceptedCount > 0
                    ? `${passed} of ${total} claims verified, ${acceptedCount} accepted with reason`
                    : `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`
                : data.state === "needs_look"
                  ? `${passed} of ${total} verified — ${openFailing.length} need${openFailing.length === 1 ? "s" : ""} a look`
                  : "Source check blocked"}
          </strong>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {data.state === "failed" && isPending && (
            <Button
              size="sm"
              variant="outline"
              disabled={retrying}
              onClick={() => void handleRetry()}
            >
              <RotateCcw size={11} />
              {retrying ? "Starting…" : "Try again"}
            </Button>
          )}
          {claims.length > 0 && (
            <button
              type="button"
              className="link-btn"
              style={{ display: "inline-flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}
              onClick={() => setExpanded((o) => !o)}
            >
              {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {expanded ? "Hide claims" : `View ${claims.length} claim${claims.length === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
      </div>

      {data.message && (
        <div style={{ fontSize: 12.5, color: "var(--soft)" }}>{data.message}</div>
      )}

      {expanded && claims.length > 0 && (
        <div className="verif-claim-list">
          {claims.map((c) => {
            const needsDecision = !c.passes && !c.accepted_reason;
            return (
              <div key={c.n} className="verif-gate-claim">
                <div className="verif-claim-top">
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span className="lbl" style={{ fontWeight: 600 }}>
                      #{c.n}
                    </span>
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

                <div className="verif-claim-text">{c.text}</div>
                {c.note && <div className="verif-claim-note">{c.note}</div>}

                {c.evidence && c.evidence.length > 0 && effectiveSpaceId && (
                  <div className="verif-evidence-row">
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
                  <div className="lbl" style={{ color: "var(--ok-ink)" }}>
                    Accepted by <strong>{c.accepted_by_name || c.accepted_by}</strong>
                    {c.accepted_at ? ` (${dateTime(c.accepted_at)})` : ""}: “{c.accepted_reason}”
                  </div>
                )}

                {acceptingN === c.n && (
                  <form
                    className="verif-inline-form"
                    onSubmit={(e) => void handleAccept(e, c.n)}
                  >
                    <input
                      className="verif-inline-input"
                      required
                      minLength={3}
                      maxLength={1000}
                      value={acceptReason}
                      onChange={(e) => setAcceptReason(e.target.value)}
                      placeholder="Written reason for letting this claim through (recorded in audit log)…"
                      aria-label={`Written reason to accept claim ${c.n}`}
                    />
                    <div className="verif-inline-actions">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setAcceptingN(null)}
                      >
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
          })}
        </div>
      )}
    </div>
  );
}
