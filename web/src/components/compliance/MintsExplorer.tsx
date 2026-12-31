import type { TokenMintRow } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import type { ExplorerSubTab } from "./compliance-types";

type MintsExplorerProps = {
  explorerBusy: boolean;
  mints: TokenMintRow[];
  mintDecision: string;
  setMintDecision: Dispatch<SetStateAction<string>>;
  mintTool: string;
  setMintTool: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

export function MintsExplorer({
  explorerBusy,
  mints,
  mintDecision,
  setMintDecision,
  mintTool,
  setMintTool,
  loadExplorer,
}: MintsExplorerProps) {
  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("mints");
        }}
      >
        <select
          className="version-select"
          aria-label="Filter mint decision"
          value={mintDecision}
          onChange={(e) => setMintDecision(e.target.value)}
        >
          <option value="">All decisions</option>
          <option value="allowed">Allowed</option>
          <option value="denied">Denied</option>
        </select>
        <input
          className="version-select"
          value={mintTool}
          onChange={(e) => setMintTool(e.target.value)}
          placeholder="Filter by tool (e.g. actions.email_send)…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="inbox-stack">
        {mints.length === 0 ? (
          <div className="empty-card">
            <strong>No matching broker token mints</strong>
          </div>
        ) : (
          mints.map((m) => (
            <div key={m.jti} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge variant={m.decision === "allowed" ? "success" : "destructive"}>{m.decision}</Badge>
                  <strong>{m.tool}</strong>
                  <Badge variant="outline">{m.audience}</Badge>
                  {m.requested_by && <span className="lbl">by {m.requested_by}</span>}
                  {m.space_id && <code className="lbl">{m.space_id}</code>}
                </div>
                <span className="lbl">{dateTime(m.created_at)}</span>
              </div>
              <div className="lbl" style={{ marginTop: 4 }}>
                Task: <code>{m.task_id}</code>
                {m.reason ? ` · Reason: ${m.reason}` : ""}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
