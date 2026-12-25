import { Check, CheckCheck, X, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { useSpace } from "@/lib/space-context";
import { ApiError, type Artifact } from "@/lib/api";
import { reviewApi, type TrackedChange } from "@/lib/review";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

type TrackedChangesPanelProps = {
  spaceId: string;
  artifactId: string;
  version: number;
  changes: TrackedChange[];
  loading: boolean;
  onSettled: (created: Artifact) => void;
  onOpenVersion: (artifactId: string) => void;
};

type PendingSettlePayload = {
  decisions?: Record<string, "accept" | "reject">;
  all?: "accept" | "reject";
  remove_comments: boolean;
};

type ConflictState = {
  reason: string;
  artifactId?: string;
  version?: number;
  payload: PendingSettlePayload;
};

export function TrackedChangesPanel({
  spaceId,
  artifactId,
  version,
  changes,
  loading,
  onSettled,
  onOpenVersion,
}: TrackedChangesPanelProps) {
  const { closed } = useSpace();
  const [decisions, setDecisions] = useState<Record<string, "accept" | "reject">>({});
  const [removeComments, setRemoveComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);

  const selectedCount = Object.keys(decisions).length;

  const setChoice = (id: string, choice: "accept" | "reject") => {
    setDecisions((prev) => {
      const next = { ...prev };
      if (next[id] === choice) delete next[id];
      else next[id] = choice;
      return next;
    });
  };

  const settle = async (payload: {
    decisions?: Record<string, "accept" | "reject">;
    all?: "accept" | "reject";
    remove_comments?: boolean;
    only_if_latest?: boolean;
  }) => {
    if (busy) return;
    const savedPayload: PendingSettlePayload = {
      ...(payload.all ? { all: payload.all } : {}),
      ...(payload.decisions ? { decisions: { ...payload.decisions } } : {}),
      remove_comments: payload.remove_comments ?? removeComments,
    };
    setBusy(true);
    setError(null);
    setConflict(null);
    try {
      const res = await reviewApi.settleTrackedChanges(spaceId, artifactId, {
        ...savedPayload,
        only_if_latest: payload.only_if_latest ?? true,
      });
      setDecisions({});
      toast.success(
        `Saved v${res.artifact.version ?? version + 1} (${res.counts.accepted} accepted, ${res.counts.rejected} rejected)`,
      );
      onSettled(res.artifact);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail?.error === "newer_version") {
        setConflict({
          reason: err.detail.reason || "Someone saved a newer version while you were reviewing.",
          artifactId: err.detail.artifact_id,
          version: err.detail.version,
          payload: savedPayload,
        });
      } else {
        const msg = (err as Error).message || "Could not update tracked changes";
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="tracked-wrap">
        <div className="lbl">Checking Word tracked changes…</div>
      </div>
    );
  }

  if (changes.length === 0) {
    return (
      <div className="tracked-wrap">
        <div className="lbl">This version has no pending Word tracked changes.</div>
      </div>
    );
  }

  return (
    <div className="tracked-wrap" data-testid="tracked-changes-panel">
      <div className="tracked-bar">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <strong style={{ fontSize: 13 }}>
            {changes.length} tracked change{changes.length === 1 ? "" : "s"} in v{version}
          </strong>
          {!closed && (
          <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={removeComments}
              onChange={(e) => setRemoveComments(e.target.checked)}
            />
            Also remove Word margin comments
          </label>
          )}
        </div>

        {!closed && <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Button
            size="sm"
            variant="accent"
            disabled={busy}
            onClick={() => void settle({ all: "accept" })}
          >
            <CheckCheck size={13} />
            Accept all
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              if (await confirmDialog({ title: `Reject all ${changes.length} tracked changes?`, body: "This saves a new version without them.", confirm: "Reject all", danger: true })) {
                void settle({ all: "reject" });
              }
            }}
          >
            <XCircle size={13} />
            Reject all
          </Button>
          {selectedCount > 0 && (
            <Button
              size="sm"
              variant="default"
              disabled={busy}
              onClick={() => void settle({ decisions })}
            >
              Save {selectedCount} decision{selectedCount === 1 ? "" : "s"} as v{version + 1}
            </Button>
          )}
        </div>}
      </div>

      {conflict && (
        <div className="alert-box" role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div>{conflict.reason}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {conflict.artifactId && (
              <Button size="sm" variant="accent" onClick={() => onOpenVersion(conflict.artifactId!)}>
                Open v{conflict.version ?? "latest"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void settle({ ...conflict.payload, only_if_latest: false })}
            >
              Save anyway
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}

      {changes.map((ch) => {
        const choice = decisions[ch.id];
        return (
          <div
            key={ch.id}
            className={cn(
              "tracked-card",
              choice === "accept" && "is-accept",
              choice === "reject" && "is-reject",
            )}
            data-testid={`tracked-change-${ch.id}`}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 12.5 }}>{ch.place || "Document"}</strong>
                <Badge variant="outline">
                  {ch.kind === "replace"
                    ? "Replace"
                    : ch.kind === "insert"
                      ? "Insert"
                      : ch.kind === "delete"
                        ? "Delete"
                        : "Formatting"}
                </Badge>
                {ch.author && <span className="lbl">{ch.author}</span>}
                {ch.date && <span className="lbl">{dateTime(ch.date)}</span>}
              </div>

              {!closed && <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <Button
                  size="sm"
                  variant={choice === "accept" ? "accent" : "outline"}
                  disabled={busy}
                  onClick={() => setChoice(ch.id, "accept")}
                >
                  <Check size={12} />
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant={choice === "reject" ? "destructive" : "outline"}
                  disabled={busy}
                  onClick={() => setChoice(ch.id, "reject")}
                >
                  <X size={12} />
                  Reject
                </Button>
              </div>}
            </div>

            {ch.kind !== "format" ? (
              <div className="tracked-sentence">
                {ch.lead && <span className="lbl">{ch.lead}</span>}
                {ch.before && <span className="review-del">{ch.before}</span>}
                {ch.before && ch.after && " "}
                {ch.after && <span className="review-ins">{ch.after}</span>}
                {ch.trail && <span className="lbl">{ch.trail}</span>}
              </div>
            ) : (
              <div className="lbl">Formatting change</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
