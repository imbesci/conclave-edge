import { Share2, ShieldAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type Message, type Space } from "@/lib/api";
import { Button } from "../ui/primitives";

type SpaceShareDrawerProps = {
  message: Message;
  currentSpaceId: string;
  allSpaces: Space[];
  onClose: () => void;
  onShared: (targetSpaceId: string) => void;
};

/**
 * Security & UX invariant (HIGH-1):
 * Preserves the user's selected destination space and redacted release draft across 5-second
 * `allSpaces` background polls by ONLY resetting local state when `message.message_id` changes.
 */
export function SpaceShareDrawer({
  message,
  currentSpaceId,
  allSpaces,
  onClose,
  onShared,
}: SpaceShareDrawerProps) {
  const destinations = useMemo(
    () =>
      allSpaces.filter(
        (s) => s.member && s.space_id !== currentSpaceId && !s.archived_at,
      ),
    [allSpaces, currentSpaceId],
  );

  const originalText = String(message.body?.text ?? "");
  const lastMsgIdRef = useRef<string | null>(null);

  const [targetId, setTargetId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [sharedToName, setSharedToName] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [blockedByLabel, setBlockedByLabel] = useState(false);
  const [showReleaseForm, setShowReleaseForm] = useState(false);
  const [redactedText, setRedactedText] = useState(originalText);
  const [justification, setJustification] = useState("");
  const [requestingRelease, setRequestingRelease] = useState(false);

  // Reset ONLY when sharing a different message (never on 5s allSpaces refreshes!)
  useEffect(() => {
    if (lastMsgIdRef.current !== message.message_id) {
      lastMsgIdRef.current = message.message_id;
      setError(undefined);
      setSharedToName(null);
      setBlockedByLabel(false);
      setShowReleaseForm(false);
      setRedactedText(String(message.body?.text ?? ""));
      setJustification("");
      setTargetId((prev) =>
        destinations.some((d) => d.space_id === prev)
          ? prev
          : (destinations[0]?.space_id ?? ""),
      );
    }
  }, [message.message_id, message.body, destinations]);

  useEffect(() => {
    if (!targetId && destinations.length > 0) {
      setTargetId(destinations[0]!.space_id);
    }
  }, [targetId, destinations]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const targetSpace = destinations.find((d) => d.space_id === targetId);

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || submitting) return;
    setSubmitting(true);
    setError(undefined);
    setSharedToName(null);
    setBlockedByLabel(false);
    setShowReleaseForm(false);
    try {
      await api.shareMessage(message.message_id, targetId);
      const destName = targetSpace?.name ?? targetId;
      setSharedToName(destName);
      toast.success(`Shared to ${destName}`);
      onShared(targetId);
    } catch (err: any) {
      const status = err?.status;
      const msg = (err as Error).message || "Could not share this message.";
      setError(msg);
      if (status === 403 || /label|barrier|compliance|release|entitlement/i.test(msg)) {
        setBlockedByLabel(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || !redactedText.trim() || !justification.trim() || requestingRelease) {
      return;
    }
    setRequestingRelease(true);
    setError(undefined);
    try {
      await api.requestRelease(
        message.message_id,
        targetId,
        redactedText.trim(),
        justification.trim(),
      );
      toast.success("Redacted release request submitted to Compliance");
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit release request.");
    } finally {
      setRequestingRelease(false);
    }
  };

  return (
    <aside
      className="aside share-drawer"
      data-testid="conclave-share-drawer"
      aria-label="Share message to another space"
    >
      <div className="drawer-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Share2 size={14} />
          <strong>Share to another space</strong>
        </div>
        <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
          <X size={14} />
        </Button>
      </div>

      <div
        style={{
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          overflowY: "auto",
        }}
      >
        <div className="cite-passage" style={{ maxHeight: 130, overflowY: "auto" }}>
          <div className="lbl" style={{ marginBottom: 4 }}>
            Selected message
          </div>
          <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>
            {originalText.slice(0, 480)}
            {originalText.length > 480 ? "…" : ""}
          </div>
        </div>

        {sharedToName && (
          <div className="safe-note">Shared to {sharedToName}</div>
        )}

        <form
          onSubmit={(e) => void handleShare(e)}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <span className="lbl">Destination space</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 200, overflowY: "auto" }}>
            {destinations.map((s) => (
              <label
                key={s.space_id}
                className="opt"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "7px 10px",
                  borderRadius: 8,
                  border: `1px solid ${targetId === s.space_id ? "var(--brand-accent)" : "var(--line)"}`,
                  background: targetId === s.space_id ? "var(--accent-bg)" : "var(--card)",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                <input
                  type="radio"
                  name="share-dest"
                  value={s.space_id}
                  checked={targetId === s.space_id}
                  onChange={() => {
                    setTargetId(s.space_id);
                    setBlockedByLabel(false);
                    setShowReleaseForm(false);
                    setError(undefined);
                    setSharedToName(null);
                  }}
                />
                <span style={{ fontWeight: 500, flex: 1 }}>{s.name}</span>
                <span className="lbl">{s.kind}</span>
              </label>
            ))}
          </div>

          {destinations.length === 0 && (
            <div className="lbl">You are not a member of any other active spaces yet.</div>
          )}

          <button
            type="submit"
            className="btn primary"
            disabled={!targetId || submitting}
          >
            {submitting ? "Sharing…" : "Share"}
          </button>
        </form>

        {error && (
          <div className="alert-box">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <ShieldAlert size={14} />
              Direct share blocked
            </div>
            <div style={{ fontSize: 12.5, marginTop: 4 }}>{error}</div>
            {blockedByLabel && !showReleaseForm && (
              <div style={{ marginTop: 8 }}>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowReleaseForm(true)}
                >
                  Request compliance release
                </Button>
              </div>
            )}
          </div>
        )}

        {blockedByLabel && showReleaseForm && (
          <form
            onSubmit={(e) => void handleRequestRelease(e)}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              padding: 12,
              borderRadius: 10,
              border: "1px solid var(--warn-line)",
              background: "var(--warn-bg)",
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 13, color: "var(--warn-ink)" }}>
              Request Compliance Redacted Release
            </div>
            <div className="lbl">
              Edit out restricted information below. Compliance will review original vs. redacted
              text before releasing it.
            </div>
            <label className="lbl" htmlFor="share-redacted-text">
              Redacted text
            </label>
            <textarea
              id="share-redacted-text"
              className="field-area"
              rows={5}
              required
              value={redactedText}
              onChange={(e) => setRedactedText(e.target.value)}
              style={{
                borderRadius: 6,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "8px 10px",
                fontSize: 12.5,
                fontFamily: "inherit",
              }}
            />
            <label className="lbl" htmlFor="share-justification">
              Business justification
            </label>
            <input
              id="share-justification"
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Why does the target space need this summary?"
              style={{
                height: 34,
                borderRadius: 6,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "0 10px",
                fontSize: 12.5,
              }}
            />
            <Button
              type="submit"
              size="sm"
              variant="default"
              disabled={!redactedText.trim() || !justification.trim() || requestingRelease}
            >
              {requestingRelease ? "Submitting…" : "Submit to Compliance"}
            </Button>
          </form>
        )}
      </div>
    </aside>
  );
}
