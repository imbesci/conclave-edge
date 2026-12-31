import { preview } from "@/lib/format/preview";
import { ShieldAlert, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useRef, useState } from "react";

import { type Message, type Space } from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { Button } from "@/components/ui/Button";
import { useShareRequest } from "./useShareRequest";
import { ReleaseRequestForm } from "./ReleaseRequestForm";

type SpaceShareDrawerProps = {
  message: Message;
  currentSpaceId: string;
  allSpaces: Space[];
  onClose: () => void;
  onShared: (targetSpaceId: string) => void;
};

type ShareFormProps = {
  destinations: Space[];
  targetId: string;
  setTargetId: Dispatch<SetStateAction<string>>;
  setSharedToName: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setBlockedByLabel: Dispatch<SetStateAction<boolean>>;
  setShowReleaseForm: Dispatch<SetStateAction<boolean>>;
  submitting: boolean;
  handleShare: (e: React.FormEvent) => Promise<void>;
};

function ShareForm({
  destinations,
  targetId,
  setTargetId,
  setSharedToName,
  setError,
  setBlockedByLabel,
  setShowReleaseForm,
  submitting,
  handleShare,
}: ShareFormProps) {
  return (
    <form onSubmit={(e) => void handleShare(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
  );
}

type SpaceShareBlockedNoticeProps = {
  canRedactedReleases: boolean;
  error: string;
  blockedByLabel: boolean;
  showReleaseForm: boolean;
  setShowReleaseForm: Dispatch<SetStateAction<boolean>>;
};

function SpaceShareBlockedNotice({
  canRedactedReleases,
  error,
  blockedByLabel,
  showReleaseForm,
  setShowReleaseForm,
}: SpaceShareBlockedNoticeProps) {
  return (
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
  const shareRequest = useShareRequest({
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
  const { submitting, handleShare } = shareRequest;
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

        <ShareForm
          destinations={destinations}
          targetId={targetId}
          setTargetId={setTargetId}
          setSharedToName={setSharedToName}
          setError={setError}
          setBlockedByLabel={setBlockedByLabel}
          setShowReleaseForm={setShowReleaseForm}
          submitting={submitting}
          handleShare={handleShare}
        />

        {error && (
          <SpaceShareBlockedNotice
            canRedactedReleases={canRedactedReleases}
            error={error}
            blockedByLabel={blockedByLabel}
            showReleaseForm={showReleaseForm}
            setShowReleaseForm={setShowReleaseForm}
          />
        )}

        {blockedByLabel && canRedactedReleases && showReleaseForm && (
          <ReleaseRequestForm
            redactedText={redactedText}
            setRedactedText={setRedactedText}
            shareRequest={shareRequest}
          />
        )}
      </div>
    </aside>
  );
}
