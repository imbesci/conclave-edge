import type { ReleaseRequest } from "@/lib/api";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Check, GitFork, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import { SendCheckPanel } from "../verification/send-check/SendCheckPanel";

type ReleaseCardProps = {
  decidesReleases: boolean;
  decideRelease: (id: string, allow: boolean) => Promise<void>;
  setLineageMsgId: Dispatch<SetStateAction<string | null>>;
  blockedReleases: Record<string, boolean>;
  setBlockedReleases: Dispatch<SetStateAction<Record<string, boolean>>>;
  r: ReleaseRequest;
};
export function ReleaseCard({
  decidesReleases,
  decideRelease,
  setLineageMsgId,
  blockedReleases,
  setBlockedReleases,
  r,
}: ReleaseCardProps) {
  return (
    <div className="inbox-card">
      <div className="inbox-card-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong>
            {r.source_space_name || r.source_space_id} → {r.target_space_name || r.target_space_id}
          </strong>
          <span
            className={cn(
              "state lbl",
              r.status === "approved" ? "is-ok" : r.status === "pending" && "is-warn",
            )}
          >
            {r.status[0]!.toUpperCase() + r.status.slice(1)}
          </span>
        </div>
        <span className="lbl">{dateTime(r.created_at)}</span>
      </div>

      <div className="lbl" style={{ marginTop: 4 }}>
        Requested by {r.requester_name || r.requested_by} · Justification: <b>{r.justification}</b>
      </div>

      <div className="release-compare">
        {r.original_text && (
          <div className="release-pane">
            <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
              Original (restricted)
            </div>
            <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>{r.original_text}</div>
          </div>
        )}
        <div className="release-pane">
          <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
            Proposed redacted release
          </div>
          <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>{r.redacted_text}</div>
        </div>
      </div>

      <SendCheckPanel
        kind="release"
        subjectId={r.release_id}
        spaceId={r.source_space_id}
        isPending={r.status === "pending"}
        onBlockingChange={(blocked) =>
          setBlockedReleases((prev) =>
            prev[r.release_id] === blocked ? prev : { ...prev, [r.release_id]: blocked },
          )
        }
      />

      <div className="inbox-card-actions">
        <Button size="sm" variant="ghost" onClick={() => setLineageMsgId(r.source_message_id)}>
          <GitFork size={12} /> Inspect lineage
        </Button>
        {decidesReleases && r.status === "pending" && (
          <>
            <Button
              size="sm"
              variant="accent"
              disabled={Boolean(blockedReleases[r.release_id])}
              title={blockedReleases[r.release_id] ? "Must pass source check before releasing" : undefined}
              onClick={() => void decideRelease(r.release_id, true)}
            >
              <Check size={12} /> Approve &amp; release
            </Button>
            <Button size="sm" variant="outline" onClick={() => void decideRelease(r.release_id, false)}>
              <X size={12} /> Deny
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
