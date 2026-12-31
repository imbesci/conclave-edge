import { type AuditEventRow, type TokenMintRow, type EntitlementEventRow, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState, useEffect } from "react";
import { toast } from "sonner";
import type { ComplianceTab, ExplorerSubTab } from "../compliance-types";

type UseEntitlementExplorerOptions = {
  seesAudit: boolean;
  tab: ComplianceTab;
  load: () => Promise<void>;
  explorerSub: ExplorerSubTab;
  setExplorerBusy: Dispatch<SetStateAction<boolean>>;
  setAuditEvents: Dispatch<SetStateAction<AuditEventRow[]>>;
  setAuditStreams: Dispatch<SetStateAction<string[]>>;
  evStream: string;
  evOp: string;
  evQuery: string;
  setMints: Dispatch<SetStateAction<TokenMintRow[]>>;
  setMintSummary: Dispatch<SetStateAction<{ allowed: number; denied: number }>>;
  mintDecision: string;
  mintTool: string;
};
export function useEntitlementExplorer({
  seesAudit,
  tab,
  load,
  explorerSub,
  setExplorerBusy,
  setAuditEvents,
  setAuditStreams,
  evStream,
  evOp,
  evQuery,
  setMints,
  setMintSummary,
  mintDecision,
  mintTool,
}: UseEntitlementExplorerOptions) {
  const [entitlements, setEntitlements] = useState<EntitlementEventRow[]>([]);
  const [entPrincipal, setEntPrincipal] = useState("");
  const [entGroup, setEntGroup] = useState("");
  const loadExplorer = async (sub: ExplorerSubTab = explorerSub) => {
    if (!seesAudit) return;
    setExplorerBusy(true);
    try {
      if (sub === "events") {
        const res = await api.auditEvents({
          stream: evStream || undefined,
          op: evOp || undefined,
          q: evQuery.trim() || undefined,
          limit: 100,
        });
        setAuditEvents(res.events);
        setAuditStreams(res.streams);
      } else if (sub === "mints") {
        const res = await api.auditTokenMints({
          decision: mintDecision || undefined,
          tool: mintTool.trim() || undefined,
          limit: 100,
        });
        setMints(res.mints);
        setMintSummary(res.summary);
      } else {
        const res = await api.auditEntitlements({
          principal_id: entPrincipal.trim() || undefined,
          group_id: entGroup.trim() || undefined,
          limit: 100,
        });
        setEntitlements(res.events);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not query audit logs");
    } finally {
      setExplorerBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (tab === "explorer" && seesAudit) {
      void loadExplorer(explorerSub);
    }
  }, [tab, explorerSub]);
  return { entitlements, entPrincipal, setEntPrincipal, entGroup, setEntGroup, loadExplorer };
}
