import { qs, req } from "@/lib/http/request";
import type { ReleaseRequest, WallCrossing } from "../types/approvals";
import type {
  AuditEventRow,
  AuditExport,
  BarrierConflict,
  EntitlementEventRow,
  TokenMintRow,
} from "../types/audit";

export const complianceCalls = {
  wallCrossings: (status?: string) => req<WallCrossing[]>("GET", `/api/wall-crossings${qs({ status })}`),
  requestWallCrossing: (principal_id: string, space_id: string, purpose: string, duration_hours = 72) =>
    req<WallCrossing>("POST", "/api/wall-crossings", { principal_id, space_id, purpose, duration_hours }),
  decideWallCrossing: (id: string, allow: boolean, duration_hours?: number) =>
    req<WallCrossing>("POST", `/api/wall-crossings/${id}/decide`, { allow, duration_hours }),
  revokeWallCrossing: (id: string) => req<WallCrossing>("POST", `/api/wall-crossings/${id}/revoke`),
  releases: (status?: string) => req<ReleaseRequest[]>("GET", `/api/releases${qs({ status })}`),
  requestRelease: (
    source_message_id: string,
    target_space_id: string,
    redacted_text: string,
    justification: string,
  ) =>
    req<ReleaseRequest>("POST", "/api/releases", {
      source_message_id,
      target_space_id,
      redacted_text,
      justification,
    }),
  decideRelease: (id: string, allow: boolean) =>
    req<ReleaseRequest>("POST", `/api/releases/${id}/decide`, { allow }),
  auditExports: () => req<AuditExport[]>("GET", "/api/audit/exports"),
  auditExportNow: () => req<AuditExport & { exported: boolean }>("POST", "/api/audit/export"),
  auditVerify: () =>
    req<{ valid: boolean; checked: number; head_hash?: string; error?: string }>("GET", "/api/audit/verify"),
  auditEvents: (params?: {
    stream?: string;
    op?: string;
    record_id?: string;
    q?: string;
    exported?: boolean;
    limit?: number;
    offset?: number;
  }) =>
    req<{ events: AuditEventRow[]; streams: string[]; limit: number; offset: number }>(
      "GET",
      `/api/audit/events${qs({ ...params, limit: params?.limit || undefined, offset: params?.offset || undefined })}`,
    ),
  auditTokenMints: (params?: {
    task_id?: string;
    tool?: string;
    decision?: string;
    principal_id?: string;
    space_id?: string;
    limit?: number;
  }) =>
    req<{ mints: TokenMintRow[]; summary: { allowed: number; denied: number } }>(
      "GET",
      `/api/audit/token-mints${qs({ ...params, limit: params?.limit || undefined })}`,
    ),
  auditEntitlements: (params?: { principal_id?: string; group_id?: string; op?: string; limit?: number }) =>
    req<{ events: EntitlementEventRow[] }>(
      "GET",
      `/api/audit/entitlements${qs({ ...params, limit: params?.limit || undefined })}`,
    ),
  barrierConflicts: () => req<BarrierConflict[]>("GET", "/api/barriers/conflicts"),
  addBarrierConflict: (body: { barrier_a: string; barrier_b: string; description?: string }) =>
    req<BarrierConflict>("POST", "/api/barriers/conflicts", body),
  deleteBarrierConflict: (barrier_a: string, barrier_b: string) =>
    req<{ deleted: boolean; barrier_a: string; barrier_b: string }>(
      "DELETE",
      `/api/barriers/conflicts${qs({ barrier_a, barrier_b })}`,
    ),
};
