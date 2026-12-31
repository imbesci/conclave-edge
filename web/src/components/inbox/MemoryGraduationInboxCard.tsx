import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryGraduationReady } from "@/lib/memories/memory-types";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export function MemoryGraduationInboxCard({
  candidate,
  paused,
  onDecided,
}: {
  candidate: MemoryGraduationReady;
  paused: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [verifiedUntrusted, setVerifiedUntrusted] = useState(false);
  const derivedCandTitle = Boolean(candidate.body && isTitleDerivedFromBody(candidate.title, candidate.body));
  return (
    <div className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Recurring preference</Badge>
          {!derivedCandTitle && <strong style={{ fontSize: 13.5 }}>{candidate.title}</strong>}
          <Badge>Seen in {candidate.distinct_sessions} sessions</Badge>
          {candidate.untrusted && <Badge variant="warning">Untrusted external data</Badge>}
        </div>
      </div>
      <p style={{ margin: 0, fontSize: 13 }}>{candidate.body}</p>
      {candidate.untrusted && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={verifiedUntrusted}
            onChange={(e) => setVerifiedUntrusted(e.target.checked)}
          />
          I verified this untrusted text is safe to activate as a standing preference
        </label>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused || (Boolean(candidate.untrusted) && !verifiedUntrusted)}
          onClick={async () => {
            setBusy(true);
            try {
              await memoriesApi.confirm(
                candidate.memory_id,
                candidate.untrusted ? { confirm_untrusted: true } : undefined,
              );
              toast.success("Saved across sessions");
              onDecided();
            } catch (err) {
              toast.error((err as Error).message || "Could not confirm preference");
            } finally {
              setBusy(false);
            }
          }}
        >
          Save across sessions
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || paused}
          onClick={async () => {
            setBusy(true);
            try {
              await memoriesApi.remove(candidate.memory_id);
              toast.success("Dismissed suggestion");
              onDecided();
            } catch (err) {
              toast.error((err as Error).message || "Could not dismiss suggestion");
            } finally {
              setBusy(false);
            }
          }}
        >
          Dismiss
        </Button>
      </div>
    </div>
  );
}
