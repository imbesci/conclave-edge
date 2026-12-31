import { req, qs, enc } from "@/lib/api";
import type {
  MonitorSummary,
  MonitorDetail,
  MonitorCreatePayload,
  MonitorEditPayload,
  MonitorAction,
  MonitorDraft,
} from "@/lib/monitors/monitor-types";

export const monitorsApi = {
  list: (spaceId?: string, limit = 100) =>
    req<{ monitors: MonitorSummary[]; more: boolean }>(
      "GET",
      `/api/monitors${qs({ limit, space_id: spaceId })}`,
    ),
  get: (monitorId: string) => req<MonitorDetail>("GET", `/api/monitors/${enc(monitorId)}`),
  create: (spaceId: string, payload: MonitorCreatePayload) =>
    req<MonitorSummary>("POST", `/api/spaces/${enc(spaceId)}/monitors`, payload),
  edit: (monitorId: string, payload: MonitorEditPayload) =>
    req<MonitorSummary>("PUT", `/api/monitors/${enc(monitorId)}`, payload),
  remove: (monitorId: string) => req<{ ok: boolean }>("DELETE", `/api/monitors/${enc(monitorId)}`),
  act: (monitorId: string, action: MonitorAction) =>
    req<MonitorSummary>("POST", `/api/monitors/${enc(monitorId)}/${action}`, {}),
  createDraft: (spaceId: string, body: { request?: string; message_id?: string | null }) =>
    req<MonitorDraft>("POST", `/api/spaces/${enc(spaceId)}/monitor-drafts`, body),
  getDraft: (spaceId: string, draftId: string) =>
    req<MonitorDraft>("GET", `/api/spaces/${enc(spaceId)}/monitor-drafts/${enc(draftId)}`),
};
