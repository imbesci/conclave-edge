import type { AuditExport } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useComplianceActions } from "./hooks/useComplianceActions";

type AuditExportsPanelProps = {
  exportsList: AuditExport[];
  complianceActions: ReturnType<typeof useComplianceActions>;
};
export function AuditExportsPanel({ exportsList, complianceActions }: AuditExportsPanelProps) {
  const { busyAudit, exportNow, verifyResult, verifyChain } = complianceActions;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="accent" disabled={busyAudit} onClick={() => void exportNow()}>
          Export now
        </Button>
        <Button variant="outline" disabled={busyAudit} onClick={() => void verifyChain()}>
          Verify exports
        </Button>
      </div>

      {verifyResult && (
        <div className={verifyResult.valid ? "safe-note" : "alert-box"}>
          {verifyResult.valid ? (
            <>
              <b>Hash chain verified:</b> {verifyResult.checked} batches intact. Head:{" "}
              <code>{verifyResult.head_hash?.slice(0, 16)}…</code>
            </>
          ) : (
            <>
              <b>Verification failed:</b> {verifyResult.error}
            </>
          )}
        </div>
      )}

      <div className="inbox-stack">
        {exportsList.map((ex) => (
          <div key={ex.export_id} className="inbox-card">
            <div className="inbox-card-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <strong>Batch #{ex.batch_seq}</strong>
                <Badge variant="outline">{ex.record_count} records</Badge>
              </div>
              <span className="lbl">{dateTime(ex.created_at)}</span>
            </div>
            <div className="lbl" style={{ marginTop: 4 }}>
              Hash: <code>{ex.bundle_hash.slice(0, 24)}…</code> · URI: <code>{ex.s3_uri}</code>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
