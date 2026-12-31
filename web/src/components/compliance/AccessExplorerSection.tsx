import { AccessExplorerPanel } from "./AccessExplorerPanel";
import { useAccessExplorer } from "./hooks/useAccessExplorer";

type AccessExplorerSectionProps = {
  accessExplorer: ReturnType<typeof useAccessExplorer>;
};
export function AccessExplorerSection({ accessExplorer }: AccessExplorerSectionProps) {
  const {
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
  } = accessExplorer;
  const { mintSummary, mintDecision, setMintDecision, entitlementExplorer } = accessReview;
  const { loadExplorer } = entitlementExplorer;
  return (
    <AccessExplorerPanel
      mintTool={mintTool}
      setMintTool={setMintTool}
      explorerSub={explorerSub}
      setExplorerSub={setExplorerSub}
      explorerBusy={explorerBusy}
      auditEvents={auditEvents}
      auditStreams={auditStreams}
      evStream={evStream}
      setEvStream={setEvStream}
      evOp={evOp}
      setEvOp={setEvOp}
      evQuery={evQuery}
      setEvQuery={setEvQuery}
      mints={mints}
      mintSummary={mintSummary}
      mintDecision={mintDecision}
      setMintDecision={setMintDecision}
      entitlementExplorer={entitlementExplorer}
      loadExplorer={loadExplorer}
    />
  );
}
