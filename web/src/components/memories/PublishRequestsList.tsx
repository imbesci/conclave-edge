import type { Person } from "@/lib/api";
import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { type MemoryChangeRequest } from "@/lib/memories/memory-types";
import { usePublishRequests } from "./hooks/usePublishRequests";
import { dateTime } from "@/lib/format/times";
import { AlertTriangle, Shield } from "lucide-react";
import { Badge } from "../ui/Badge";
import { PublishRequestActions } from "./PublishRequestActions";
import { EmptyState } from "@/components/ui/EmptyState";

export type PublishRequestsListProps = {
  me: Person;
  requests: MemoryChangeRequest[];
  loadAll: () => Promise<void>;
  publishRequests: ReturnType<typeof usePublishRequests>;
};
export function PublishRequestsList({ me, requests, loadAll, publishRequests }: PublishRequestsListProps) {
  const { attestedReqs, setAttestedReqs, handleDecideRequest } = publishRequests;

  return (
    <div className={requests.length > 0 ? "tactile-hairline-list" : "flex flex-col gap-2.5"}>
      {requests.length === 0 ? (
        <EmptyState
          icon={<Shield size={20} />}
          title="No pending memory requests"
          description="Agent removal proposals, space directive confirmations, and division publications appear here."
        />
      ) : (
        requests.map((req) => {
          const derived = isTitleDerivedFromBody(req.snapshot_title || "", req.snapshot_body || "");
          return (
            <div
              key={req.request_id}
              className="flex flex-col gap-2.5 border-b border-border px-1.5 py-4 transition-colors hover:bg-[var(--hover)]"
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  {!derived && (
                    <strong style={{ fontSize: 14 }}>{req.snapshot_title || req.request_kind}</strong>
                  )}
                  <Badge variant="outline">{req.request_kind.replace(/_/g, " ")}</Badge>
                  <Badge variant={req.target_authority === "directive" ? "success" : "secondary"}>
                    {req.target_authority}
                  </Badge>
                  <Badge
                    variant={
                      req.status === "pending"
                        ? "warning"
                        : req.status === "applied"
                          ? "success"
                          : "secondary"
                    }
                  >
                    {req.status}
                  </Badge>
                  {req.untrusted_source && (
                    <Badge variant="warning">
                      <AlertTriangle size={11} /> Run read untrusted external data
                    </Badge>
                  )}
                </div>
                <span className="lbl">
                  By {req.requested_by_name || req.requested_by} · {dateTime(req.created_at)}
                </span>
              </div>
              {req.rationale && (
                <div style={{ fontSize: 12.5, color: "var(--soft)" }}>
                  <span className="lbl" style={{ marginRight: 6 }}>
                    Rationale:
                  </span>
                  {req.rationale}
                </div>
              )}
              {req.snapshot_body && (
                <div
                  style={{
                    fontSize: 13,
                    lineHeight: 1.5,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--surface-subtle)",
                    color: "var(--text)",
                  }}
                >
                  {req.snapshot_body}
                </div>
              )}
              <div className="lbl" style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                SHA-256: {req.snapshot_sha256.slice(0, 16)}…
              </div>
              {req.status === "pending" && req.can_decide && req.request_kind !== "remove_active" && (
                <label
                  className="lbl"
                  style={{
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                    cursor: "pointer",
                    color: "var(--soft)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(attestedReqs[req.request_id])}
                    onChange={(e) =>
                      setAttestedReqs((prev) => ({ ...prev, [req.request_id]: e.target.checked }))
                    }
                  />
                  I reviewed this frozen memory snapshot (<code>{req.snapshot_sha256.slice(0, 12)}…</code>)
                </label>
              )}
              {req.status === "pending" && (
                <PublishRequestActions
                  me={me}
                  loadAll={loadAll}
                  attestedReqs={attestedReqs}
                  handleDecideRequest={handleDecideRequest}
                  req={req}
                />
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
