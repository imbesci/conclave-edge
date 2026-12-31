import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryShare } from "@/lib/memories/memory-types";
import { Check, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

type ShareRequestsListProps = {
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  loadAll: () => Promise<void>;
  handleRespondShare: (sh: MemoryShare, action: "accept" | "reaccept" | "decline" | "mute") => Promise<void>;
};
export function ShareRequestsList({ shares, loadAll, handleRespondShare }: ShareRequestsListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {shares.incoming.length === 0 ? (
        <div className="page-empty">
          <Share2 size={20} />
          <h2>No shared memories yet</h2>
          <p>When a colleague shares a personal memory with you, accept or review updates here.</p>
        </div>
      ) : (
        shares.incoming.map((sh) => {
          const derived = isTitleDerivedFromBody(sh.title, sh.body);
          return (
            <div
              key={sh.share_id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 12,
                padding: "14px 16px",
                background: "var(--card)",
                boxShadow: "var(--shadow-card)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {!derived && <strong style={{ fontSize: 14 }}>{sh.title}</strong>}
                  <Badge variant={sh.authority === "directive" ? "success" : "secondary"}>
                    {sh.authority}
                  </Badge>
                  <Badge variant={sh.status === "accepted" ? "success" : "warning"}>{sh.status}</Badge>
                  {sh.needs_reacceptance && (
                    <Badge variant="warning">Updated to v{sh.version} — review diff to re-accept</Badge>
                  )}
                </div>
                <span className="lbl">From {sh.owner_name || sh.owner_id}</span>
              </div>
              {sh.note && <div className="lbl">Note: {sh.note}</div>}
              {sh.needs_reacceptance && sh.accepted_body ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12.5 }}>
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: "var(--surface-subtle)",
                    }}
                  >
                    <div className="lbl" style={{ marginBottom: 4, fontWeight: 600 }}>
                      Currently active (accepted v{sh.accepted_version})
                    </div>
                    <div style={{ color: "var(--text)", lineHeight: 1.5 }}>{sh.accepted_body}</div>
                  </div>
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--warn-line)",
                      background: "var(--warn-bg)",
                    }}
                  >
                    <div
                      className="lbl"
                      style={{ marginBottom: 4, fontWeight: 600, color: "var(--warn-ink)" }}
                    >
                      Latest update (v{sh.version})
                    </div>
                    <div style={{ color: "var(--text)", lineHeight: 1.5 }}>{sh.body}</div>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--text)" }}>{sh.body}</div>
              )}
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  justifyContent: "flex-end",
                  paddingTop: 8,
                  borderTop: "1px solid var(--line)",
                }}
              >
                {sh.status === "offered" && (
                  <>
                    <Button size="sm" variant="accent" onClick={() => void handleRespondShare(sh, "accept")}>
                      <Check size={13} /> Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRespondShare(sh, "decline")}
                    >
                      Decline
                    </Button>
                  </>
                )}
                {sh.needs_reacceptance && (
                  <Button size="sm" variant="accent" onClick={() => void handleRespondShare(sh, "reaccept")}>
                    <Check size={13} /> Re-accept v{sh.version}
                  </Button>
                )}
                {sh.status === "accepted" && (
                  <Button size="sm" variant="ghost" onClick={() => void handleRespondShare(sh, "mute")}>
                    Mute
                  </Button>
                )}
                {sh.status === "muted" && (
                  <Button size="sm" variant="outline" onClick={() => void handleRespondShare(sh, "accept")}>
                    Unmute
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await memoriesApi.revokeShare(sh.share_id);
                    toast.success("Removed shared memory");
                    await loadAll();
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
