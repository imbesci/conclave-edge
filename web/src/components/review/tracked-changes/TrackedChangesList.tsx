import type { TrackedChange } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import type { ConflictState } from "./tracked-changes-types";
import { Button } from "@/components/ui/Button";
import { confirmDialog } from "@/lib/interface/confirm";
import { CheckCheck, XCircle } from "lucide-react";
import { TrackedChangeRow } from "./TrackedChangeRow";

export type TrackedChangesListProps = {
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
type TrackedChangesHeaderProps = {
  version: number;
  changes: TrackedChange[];
  closed: boolean | undefined;
  decisions: Record<string, "accept" | "reject">;
  selectedCount: number;
  removeComments: boolean;
  setRemoveComments: Dispatch<SetStateAction<boolean>>;
  busy: boolean;
  settle: (payload: {
    decisions?: Record<string, "accept" | "reject">;
    all?: "accept" | "reject";
    remove_comments?: boolean;
    only_if_latest?: boolean;
  }) => Promise<void>;
};

function TrackedChangesHeader({
  version,
  changes,
  closed,
  decisions,
  selectedCount,
  removeComments,
  setRemoveComments,
  busy,
  settle,
}: TrackedChangesHeaderProps) {
  return (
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
  );
}

export function TrackedChangesList({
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
      <TrackedChangesHeader
        version={version}
        changes={changes}
        closed={closed}
        decisions={decisions}
        selectedCount={selectedCount}
        removeComments={removeComments}
        setRemoveComments={setRemoveComments}
        busy={busy}
        settle={settle}
      />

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
