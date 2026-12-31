import { dateTime } from "@/lib/format/times";
import { Search } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import type { ExplorerSubTab } from "./compliance-types";
import { useEntitlementExplorer } from "./hooks/useEntitlementExplorer";

type EntitlementsExplorerProps = {
  explorerBusy: boolean;
  entitlementExplorer: ReturnType<typeof useEntitlementExplorer>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

export function EntitlementsExplorer({
  explorerBusy,
  entitlementExplorer,
  loadExplorer,
}: EntitlementsExplorerProps) {
  const { entitlements, entPrincipal, setEntPrincipal, entGroup, setEntGroup } = entitlementExplorer;

  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("entitlements");
        }}
      >
        <input
          className="version-select"
          value={entPrincipal}
          onChange={(e) => setEntPrincipal(e.target.value)}
          placeholder="Principal ID (e.g. ana)…"
        />
        <input
          className="version-select"
          value={entGroup}
          onChange={(e) => setEntGroup(e.target.value)}
          placeholder="Group ID (e.g. deal-falcon)…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="inbox-stack">
        {entitlements.length === 0 ? (
          <div className="empty-card">
            <strong>No entitlement sync events found</strong>
          </div>
        ) : (
          entitlements.map((ev) => (
            <div key={ev.event_id} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Badge variant={ev.op === "add" ? "success" : "warning"}>{ev.op}</Badge>
                  <strong>{ev.principal_id}</strong>
                  <span className="lbl">→</span>
                  <Badge variant="outline">{ev.group_id}</Badge>
                </div>
                <span className="lbl">{dateTime(ev.received_at)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
