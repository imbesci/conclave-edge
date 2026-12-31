import { Check, CheckCheck, X, XCircle } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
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

type TrackedChangesListProps = {
  version: number;
  changes: TrackedChange[];
  onOpenVersion: (artifactId: string) => void;
  closed: boolean | undefined;
  decisions: Record<string, "accept" | "reject">;
  selectedCount: number;
  setChoice: (id: string, choice: "accept" | "reject") => void;
  removeComments: boolean;
  setRemoveComments: Dispatch<SetStateAction<boolean>>;
  busy: boolean;
  error: string | null;
  conflict: ConflictState | null;
  settle: (payload: {
    decisions?: Record<string, "accept" | "reject">;
    all?: "accept" | "reject";
    remove_comments?: boolean;
    only_if_latest?: boolean;
  }) => Promise<void>;
};

type TrackedChangeRowProps = {
  closed: boolean | undefined;
  setChoice: (id: string, choice: "accept" | "reject") => void;
  busy: boolean;
  ch: TrackedChange;
  choice: "accept" | "reject";
};

function TrackedChangeRow({ closed, setChoice, busy, ch, choice }: TrackedChangeRowProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-[10px] border bg-[var(--card)] px-3 py-2.5",
        choice === "accept"
          ? "border-[var(--ok)]"
          : choice === "reject"
            ? "border-[var(--alert-ink)]"
            : "border-[var(--line)]",
      )}
      data-testid={`tracked-change-${ch.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <strong className="text-[12.5px]">{ch.place || "Document"}</strong>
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

        {!closed && (
          <div className="flex items-center gap-1">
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
          </div>
        )}
      </div>

      {ch.kind !== "format" ? (
        <div className="rounded-md bg-[var(--panel)] px-[9px] py-1.5 text-[13px] leading-[1.55] [overflow-wrap:anywhere]">
          {ch.lead && <span className="lbl">{ch.lead}</span>}
          {ch.before && (
            <span className="rounded-[3px] bg-[rgba(225,29,72,0.1)] px-[3px] text-[var(--alert-ink)] line-through">
              {ch.before}
            </span>
          )}
          {ch.before && ch.after && " "}
          {ch.after && (
            <span className="rounded-[3px] bg-[rgba(5,150,105,0.12)] px-[3px] font-medium text-[var(--ok)]">
              {ch.after}
            </span>
          )}
          {ch.trail && <span className="lbl">{ch.trail}</span>}
        </div>
      ) : (
        <div className="lbl">Formatting change</div>
      )}
    </div>
  );
}

function TrackedChangesList({
  version,
  changes,
  onOpenVersion,
  closed,
  decisions,
  selectedCount,
  setChoice,
  removeComments,
  setRemoveComments,
  busy,
  error,
  conflict,
  settle,
}: TrackedChangesListProps) {
  return (
    <div className="flex flex-col gap-2.5 p-3.5" data-testid="tracked-changes-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
        <div className="flex flex-col gap-1">
          <strong className="text-[13px]">
            {changes.length} tracked change{changes.length === 1 ? "" : "s"} in v{version}
          </strong>
          {!closed && (
            <label className="lbl inline-flex items-center gap-[5px] text-[12px]">
              <input
                type="checkbox"
                checked={removeComments}
                onChange={(e) => setRemoveComments(e.target.checked)}
              />
              Also remove Word margin comments
            </label>
          )}
        </div>

        {!closed && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="accent" disabled={busy} onClick={() => void settle({ all: "accept" })}>
              <CheckCheck size={13} />
              Accept all
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (
                  await confirmDialog({
                    title: `Reject all ${changes.length} tracked changes?`,
                    body: "This saves a new version without them.",
                    confirm: "Reject all",
                    danger: true,
                  })
                ) {
                  void settle({ all: "reject" });
                }
              }}
            >
              <XCircle size={13} />
              Reject all
            </Button>
            {selectedCount > 0 && (
              <Button size="sm" variant="default" disabled={busy} onClick={() => void settle({ decisions })}>
                Save {selectedCount} decision{selectedCount === 1 ? "" : "s"} as v{version + 1}
              </Button>
            )}
          </div>
        )}
      </div>

      {conflict && (
        <div className="alert-box flex flex-col gap-2" role="alert">
          <div>{conflict.reason}</div>
          <div className="flex flex-wrap gap-1.5">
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
          <TrackedChangeRow
            key={ch.id}
            closed={closed}
            setChoice={setChoice}
            busy={busy}
            ch={ch}
            choice={choice}
          />
        );
      })}
    </div>
  );
}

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
