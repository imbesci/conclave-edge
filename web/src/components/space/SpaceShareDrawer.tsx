import { preview } from "@/lib/utils";
import { ShieldAlert, X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { api, type Message, type Space } from "@/lib/api";
import { useFeature } from "@/lib/feature-flags";
import { Button } from "../ui/primitives";

type SpaceShareDrawerProps = {
  message: Message;
  currentSpaceId: string;
  allSpaces: Space[];
  onClose: () => void;
  onShared: (targetSpaceId: string) => void;
};

type UseShareRequestOptions = {
  message: Message;
  onClose: () => void;
  onShared: (targetSpaceId: string) => void;
  destinations: Space[];
  lastMsgIdRef: RefObject<string | null>;
  targetId: string;
  setTargetId: Dispatch<SetStateAction<string>>;
  setSharedToName: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setBlockedByLabel: Dispatch<SetStateAction<boolean>>;
  setShowReleaseForm: Dispatch<SetStateAction<boolean>>;
  redactedText: string;
  setRedactedText: Dispatch<SetStateAction<string>>;
};

function useShareRequest({
  message,
  onClose,
  onShared,
  destinations,
  lastMsgIdRef,
  targetId,
  setTargetId,
  setSharedToName,
  setError,
  setBlockedByLabel,
  setShowReleaseForm,
  redactedText,
  setRedactedText,
}: UseShareRequestOptions) {
  const [justification, setJustification] = useState("");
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
        destinations.some((d) => d.space_id === prev) ? prev : (destinations[0]?.space_id ?? ""),
      );
    }
  }, [message.message_id, message.body, destinations]);
  useEffect(() => {
    if (!targetId && destinations.length > 0) {
      setTargetId(destinations[0]!.space_id);
    }
  }, [targetId, destinations]);
  const targetSpace = destinations.find((d) => d.space_id === targetId);
  const [submitting, setSubmitting] = useState(false);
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
      if (status === 403) {
        setBlockedByLabel(true);
      }
    } finally {
      setSubmitting(false);
    }
  };
  const [requestingRelease, setRequestingRelease] = useState(false);
  const handleRequestRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || !redactedText.trim() || !justification.trim() || requestingRelease) {
      return;
    }
    setRequestingRelease(true);
    setError(undefined);
    try {
      await api.requestRelease(message.message_id, targetId, redactedText.trim(), justification.trim());
      toast.success("Redacted release request submitted to Compliance");
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit release request.");
    } finally {
      setRequestingRelease(false);
    }
  };
  return {
    justification,
    setJustification,
    submitting,
    handleShare,
    requestingRelease,
    handleRequestRelease,
  };
}

type ReleaseRequestFormProps = {
  redactedText: string;
  setRedactedText: Dispatch<SetStateAction<string>>;
  justification: string;
  setJustification: Dispatch<SetStateAction<string>>;
  requestingRelease: boolean;
  handleRequestRelease: (e: React.FormEvent) => Promise<void>;
};

function ReleaseRequestForm({
  redactedText,
  setRedactedText,
  justification,
  setJustification,
  requestingRelease,
  handleRequestRelease,
}: ReleaseRequestFormProps) {
  return (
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
        Edit out restricted information below. Compliance will review original vs. redacted text before
        releasing it.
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
  );
}

export function SpaceShareDrawer({
  message,
  currentSpaceId,
  allSpaces,
  onClose,
  onShared,
}: SpaceShareDrawerProps) {
  const canRedactedReleases = useFeature("redacted_releases");
  const destinations = useMemo(
    () => allSpaces.filter((s) => s.member && s.space_id !== currentSpaceId && !s.archived_at),
    [allSpaces, currentSpaceId],
  );
  const originalText = String(message.body?.text ?? "");
  const lastMsgIdRef = useRef<string | null>(null);
  const [targetId, setTargetId] = useState<string>("");
  const [sharedToName, setSharedToName] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [blockedByLabel, setBlockedByLabel] = useState(false);
  const [showReleaseForm, setShowReleaseForm] = useState(false);
  const [redactedText, setRedactedText] = useState(originalText);
  const {
    justification,
    setJustification,
    submitting,
    handleShare,
    requestingRelease,
    handleRequestRelease,
  } = useShareRequest({
    message,
    onClose,
    onShared,
    destinations,
    lastMsgIdRef,
    targetId,
    setTargetId,
    setSharedToName,
    setError,
    setBlockedByLabel,
    setShowReleaseForm,
    redactedText,
    setRedactedText,
  });
  return (
    <aside
      className="aside share-drawer"
      data-testid="conclave-share-drawer"
      aria-label="Share message to another space"
    >
      <div className="drawer-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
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
        <p className="share-quote">{preview(originalText, 360)}</p>

        {sharedToName && <div className="safe-note">Shared to {sharedToName}</div>}

        <form
          onSubmit={(e) => void handleShare(e)}
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <span className="lbl">Share to</span>
          <div className="row-list share-list">
            {destinations.map((s) => (
              <label key={s.space_id} className="share-opt">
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
                <span className="truncate" style={{ fontWeight: 500, flex: 1, minWidth: 0 }}>
                  {s.name}
                </span>
                <span className="lbl shrink-0">
                  {s.kind === "personal" ? "Private chat" : s.kind === "division" ? "Division" : ""}
                </span>
              </label>
            ))}
          </div>

          {destinations.length === 0 && (
            <div className="lbl">You are not a member of any other active spaces yet.</div>
          )}

          <Button type="submit" variant="accent" disabled={!targetId || submitting}>
            {submitting ? "Sharing…" : "Share"}
          </Button>
        </form>

        {error && (
          <div className="alert-box">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <ShieldAlert size={14} />
              Direct share blocked
            </div>
            <div style={{ fontSize: 12.5, marginTop: 4 }}>{error}</div>
            {blockedByLabel && canRedactedReleases && !showReleaseForm && (
              <div style={{ marginTop: 8 }}>
                <Button size="sm" variant="outline" onClick={() => setShowReleaseForm(true)}>
                  Request compliance release
                </Button>
              </div>
            )}
          </div>
        )}

        {blockedByLabel && canRedactedReleases && showReleaseForm && (
          <ReleaseRequestForm
            redactedText={redactedText}
            setRedactedText={setRedactedText}
            justification={justification}
            setJustification={setJustification}
            requestingRelease={requestingRelease}
            handleRequestRelease={handleRequestRelease}
          />
        )}
      </div>
    </aside>
  );
}
