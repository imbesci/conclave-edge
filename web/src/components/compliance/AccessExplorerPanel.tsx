import { cn } from "@/lib/utils";
import { RefreshCw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import type { ExplorerSubTab } from "./compliance-types";
import type { AuditEventRow, TokenMintRow } from "@/lib/api";
import { EntitlementsExplorer } from "./EntitlementsExplorer";
import { MintsExplorer } from "./MintsExplorer";
import { EventsExplorer } from "./EventsExplorer";
import { useEntitlementExplorer } from "./hooks/useEntitlementExplorer";

type ExplorerTabsProps = {
  explorerSub: ExplorerSubTab;
  setExplorerSub: Dispatch<SetStateAction<ExplorerSubTab>>;
  explorerBusy: boolean;
  mintSummary: { allowed: number; denied: number };
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};
export function ExplorerTabs({
  explorerSub,
  setExplorerSub,
  explorerBusy,
  mintSummary,
  loadExplorer,
}: ExplorerTabsProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
      }}
    >
      <div className="tab-strip compact">
        <button
          type="button"
          className={cn(explorerSub === "events" && "on")}
          onClick={() => setExplorerSub("events")}
        >
          Audit events
        </button>
        <button
          type="button"
          className={cn(explorerSub === "mints" && "on")}
          onClick={() => setExplorerSub("mints")}
        >
          Access tokens
          <span className="seg-count">
            {mintSummary.allowed} allowed, {mintSummary.denied} denied
          </span>
        </button>
        <button
          type="button"
          className={cn(explorerSub === "entitlements" && "on")}
          onClick={() => setExplorerSub("entitlements")}
        >
          Entitlements
        </button>
      </div>
      <Button size="sm" variant="outline" disabled={explorerBusy} onClick={() => void loadExplorer()}>
        <RefreshCw size={12} /> Refresh
      </Button>
    </div>
  );
}
type AccessExplorerPanelProps = {
  mintTool: string;
  setMintTool: Dispatch<SetStateAction<string>>;
  explorerSub: ExplorerSubTab;
  setExplorerSub: Dispatch<SetStateAction<ExplorerSubTab>>;
  explorerBusy: boolean;
  auditEvents: AuditEventRow[];
  auditStreams: string[];
  evStream: string;
  setEvStream: Dispatch<SetStateAction<string>>;
  evOp: string;
  setEvOp: Dispatch<SetStateAction<string>>;
  evQuery: string;
  setEvQuery: Dispatch<SetStateAction<string>>;
  mints: TokenMintRow[];
  mintSummary: { allowed: number; denied: number };
  mintDecision: string;
  setMintDecision: Dispatch<SetStateAction<string>>;
  entitlementExplorer: ReturnType<typeof useEntitlementExplorer>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};
export function AccessExplorerPanel({
  mintTool,
  setMintTool,
  explorerSub,
  setExplorerSub,
  explorerBusy,
  auditEvents,
  auditStreams,
  evStream,
  setEvStream,
  evOp,
  setEvOp,
  evQuery,
  setEvQuery,
  mints,
  mintSummary,
  mintDecision,
  setMintDecision,
  entitlementExplorer,
  loadExplorer,
}: AccessExplorerPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ExplorerTabs
        explorerSub={explorerSub}
        setExplorerSub={setExplorerSub}
        explorerBusy={explorerBusy}
        mintSummary={mintSummary}
        loadExplorer={loadExplorer}
      />

      {explorerSub === "events" && (
        <EventsExplorer
          explorerBusy={explorerBusy}
          auditEvents={auditEvents}
          auditStreams={auditStreams}
          evStream={evStream}
          setEvStream={setEvStream}
          evOp={evOp}
          setEvOp={setEvOp}
          evQuery={evQuery}
          setEvQuery={setEvQuery}
          loadExplorer={loadExplorer}
        />
      )}

      {explorerSub === "mints" && (
        <MintsExplorer
          explorerBusy={explorerBusy}
          mints={mints}
          mintDecision={mintDecision}
          setMintDecision={setMintDecision}
          mintTool={mintTool}
          setMintTool={setMintTool}
          loadExplorer={loadExplorer}
        />
      )}

      {explorerSub === "entitlements" && (
        <EntitlementsExplorer
          explorerBusy={explorerBusy}
          entitlementExplorer={entitlementExplorer}
          loadExplorer={loadExplorer}
        />
      )}
    </div>
  );
}
