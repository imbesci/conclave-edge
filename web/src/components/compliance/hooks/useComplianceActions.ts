import { type BarrierConflict, api } from "@/lib/api";
import { useState } from "react";
import { toast } from "sonner";

export function useComplianceActions(load: () => Promise<void>) {
  const removeWall = async (w: BarrierConflict) => {
    try {
      await api.deleteBarrierConflict(w.barrier_a, w.barrier_b);
      toast.success(`Removed conflict ${w.barrier_a} ↔ ${w.barrier_b}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove ethical wall");
    }
  };
  const decideCrossing = async (id: string, allow: boolean) => {
    try {
      await api.decideWallCrossing(id, allow);
      toast.success(allow ? "Wall-crossing approved" : "Wall-crossing denied");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not update wall-crossing");
    }
  };
  const revokeCrossing = async (id: string) => {
    try {
      await api.revokeWallCrossing(id);
      toast.success("Wall-crossing revoked");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not revoke wall-crossing");
    }
  };
  const decideRelease = async (id: string, allow: boolean) => {
    try {
      await api.decideRelease(id, allow);
      toast.success(allow ? "Redacted release approved & delivered" : "Release denied");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide release");
    }
  };
  const [busyAudit, setBusyAudit] = useState(false);
  const exportNow = async () => {
    setBusyAudit(true);
    try {
      const res = await api.auditExportNow();
      toast.success(
        res.exported
          ? `Exported WORM batch #${res.batch_seq} (${res.record_count} records)`
          : "No new audit records since last batch",
      );
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Export failed");
    } finally {
      setBusyAudit(false);
    }
  };
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    checked: number;
    head_hash?: string;
    error?: string;
  } | null>(null);
  const verifyChain = async () => {
    setBusyAudit(true);
    try {
      const res = await api.auditVerify();
      setVerifyResult(res);
    } catch (err) {
      toast.error((err as Error).message || "Verification failed");
    } finally {
      setBusyAudit(false);
    }
  };
  return {
    removeWall,
    decideCrossing,
    revokeCrossing,
    decideRelease,
    busyAudit,
    exportNow,
    verifyResult,
    verifyChain,
  };
}
