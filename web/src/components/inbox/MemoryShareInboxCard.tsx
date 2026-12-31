import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryShare } from "@/lib/memories/memory-types";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export function MemoryShareInboxCard({
  share,
  paused,
  onDecided,
}: {
  share: MemoryShare;
  paused: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const respond = async (action: "accept" | "reaccept" | "decline") => {
    if (busy || paused) return;
    setBusy(true);
    try {
      await memoriesApi.respondShare(share.share_id, action);
      toast.success(action === "decline" ? "Shared memory declined" : "Shared memory accepted");
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not update share");
    } finally {
      setBusy(false);
    }
  };
  const derivedShareTitle = Boolean(share.body && isTitleDerivedFromBody(share.title, share.body));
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
          <Badge variant="outline">Shared memory</Badge>
          {!derivedShareTitle && <strong style={{ fontSize: 13.5 }}>{share.title}</strong>}
          {share.needs_reacceptance && <Badge variant="warning">Updated to v{share.version}</Badge>}
        </div>
        <span className="lbl">From {share.owner_name || share.owner_id}</span>
      </div>
      {share.body && <p style={{ margin: 0, fontSize: 13 }}>{share.body}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused}
          onClick={() => void respond(share.needs_reacceptance ? "reaccept" : "accept")}
        >
          {share.needs_reacceptance ? `Re-accept v${share.version}` : "Accept & inherit"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void respond("decline")}>
          Decline
        </Button>
      </div>
    </div>
  );
}
