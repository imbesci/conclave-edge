import type {
  AuditEventRow,
  AuditExport,
  BarrierConflict,
  ReleaseRequest,
  TokenMintRow,
  WallCrossing,
} from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import type { ComplianceTab, ExplorerSubTab } from "../compliance-types";
import { useComplianceData } from "./useComplianceData";
import { useEntitlementExplorer } from "./useEntitlementExplorer";

type UseAccessReviewOptions = {
  seesAudit: boolean;
  complianceData: ReturnType<typeof useComplianceData>;
  mintTool: string;
  explorerSub: ExplorerSubTab;
  setExplorerBusy: Dispatch<SetStateAction<boolean>>;
  setAuditEvents: Dispatch<SetStateAction<AuditEventRow[]>>;
  setAuditStreams: Dispatch<SetStateAction<string[]>>;
  evStream: string;
  evOp: string;
  evQuery: string;
  setMints: Dispatch<SetStateAction<TokenMintRow[]>>;
};
export function useAccessReview({
  seesAudit,
  complianceData,
  mintTool,
  explorerSub,
  setExplorerBusy,
  setAuditEvents,
  setAuditStreams,
  evStream,
  evOp,
  evQuery,
  setMints,
}: UseAccessReviewOptions) {
  const { tab, load } = complianceData;
  const [mintSummary, setMintSummary] = useState<{ allowed: number; denied: number }>({
    allowed: 0,
    denied: 0,
  });
  const [mintDecision, setMintDecision] = useState("");
  const entitlementExplorer = useEntitlementExplorer({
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
  });
  return { mintSummary, mintDecision, setMintDecision, entitlementExplorer };
}
export function useAccessExplorer(
  seesAudit: boolean,
  complianceData: {
    tab: ComplianceTab;
    setTab: Dispatch<SetStateAction<ComplianceTab>>;
    crossings: WallCrossing[];
    releases: ReleaseRequest[];
    exportsList: AuditExport[];
    walls: BarrierConflict[];
    loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
    failed: string[];
    load: () => Promise<void>;
  },
) {
  const [mintTool, setMintTool] = useState("");
  const [explorerSub, setExplorerSub] = useState<ExplorerSubTab>("events");
  const [explorerBusy, setExplorerBusy] = useState(false);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [auditStreams, setAuditStreams] = useState<string[]>([]);
  const [evStream, setEvStream] = useState("");
  const [evOp, setEvOp] = useState("");
  const [evQuery, setEvQuery] = useState("");
  const [mints, setMints] = useState<TokenMintRow[]>([]);
  const accessReview = useAccessReview({
    seesAudit,
    complianceData,
    mintTool,
    explorerSub,
    setExplorerBusy,
    setAuditEvents,
    setAuditStreams,
    evStream,
    evOp,
    evQuery,
    setMints,
  });
  return {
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
    accessReview,
  };
}
