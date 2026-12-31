import { useState } from "react";
import { toast } from "sonner";

import { useSpace } from "@/lib/rooms/space-context";
import { ApiError, type Artifact } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type TrackedChange } from "@/lib/review/review-types";
import type { ConflictState, PendingSettlePayload } from "./tracked-changes-types";
import { TrackedChangesList } from "./TrackedChangesList";

type TrackedChangesPanelProps = {
  spaceId: string;
  artifactId: string;
  version: number;
  changes: TrackedChange[];
  loading: boolean;
  onSettled: (created: Artifact) => void;
  onOpenVersion: (artifactId: string) => void;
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
  const selectedCount = Object.keys(decisions).length;
  const setChoice = (id: string, choice: "accept" | "reject") => {
    setDecisions((prev) => {
      const next = { ...prev };
      if (next[id] === choice) delete next[id];
      else next[id] = choice;
      return next;
    });
  };
  const [removeComments, setRemoveComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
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
      <div className="flex flex-col gap-2.5 p-3.5">
        <div className="lbl">Checking Word tracked changes…</div>
      </div>
    );
  }
  if (changes.length === 0) {
    return (
      <div className="flex flex-col gap-2.5 p-3.5">
        <div className="lbl">This version has no pending Word tracked changes.</div>
      </div>
    );
  }
  return (
    <TrackedChangesList
      version={version}
      changes={changes}
      onOpenVersion={onOpenVersion}
      closed={closed}
      decisions={decisions}
      selectedCount={selectedCount}
      setChoice={setChoice}
      removeComments={removeComments}
      setRemoveComments={setRemoveComments}
      busy={busy}
      error={error}
      conflict={conflict}
      settle={settle}
    />
  );
}
