import type { WallCrossing } from "@/lib/api";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Check, ShieldAlert, X } from "lucide-react";
import { Button } from "../ui/Button";

type CrossingsListProps = {
  managesWalls: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideCrossing: (id: string, allow: boolean) => Promise<void>;
  revokeCrossing: (id: string) => Promise<void>;
  visibleCrossings: WallCrossing[];
};
export function CrossingsList({
  managesWalls,
  loaded,
  failed,
  decideCrossing,
  revokeCrossing,
  visibleCrossings,
}: CrossingsListProps) {
  return (
    <div className="inbox-stack">
      {!loaded.crossings ? (
        <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
      ) : visibleCrossings.length === 0 ? (
        <div className="page-empty">
          <ShieldAlert size={22} />
          <h2>No wall-crossing requests</h2>
        </div>
      ) : (
        visibleCrossings.map((wc) => (
          <div key={wc.crossing_id} className="inbox-card">
            <div className="inbox-card-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>{wc.principal_name || wc.principal_id}</strong>
                <span className="lbl">to {wc.space_name || wc.space_id}</span>
                <span
                  className={cn(
                    "state lbl",
                    wc.status === "approved" ? "is-ok" : wc.status === "pending" && "is-warn",
                  )}
                >
                  {wc.status[0]!.toUpperCase() + wc.status.slice(1)}
                </span>
              </div>
              <span className="lbl">{dateTime(wc.created_at)}</span>
            </div>
            <p style={{ margin: "6px 0", fontSize: 13 }}>{wc.purpose}</p>
            <div className="lbl">
              Requested by {wc.requester_name || wc.requested_by} for {wc.duration_hours} hours
              {wc.expires_at ? ` · Expires ${dateTime(wc.expires_at)}` : ""}
            </div>
            {managesWalls && (
              <div className="inbox-card-actions">
                {wc.status === "pending" && (
                  <>
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => void decideCrossing(wc.crossing_id, true)}
                    >
                      <Check size={12} /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void decideCrossing(wc.crossing_id, false)}
                    >
                      <X size={12} /> Deny
                    </Button>
                  </>
                )}
                {wc.status === "approved" && (
                  <Button size="sm" variant="destructive" onClick={() => void revokeCrossing(wc.crossing_id)}>
                    Revoke access
                  </Button>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
