import { enc, qs, req } from "@/lib/http/request";
import type {
  BusEvent,
  DigestResponse,
  EventSource,
  WorkflowAgent,
  WorkflowRun,
  WorkflowStateEntry,
} from "../types/workflows";

export const workflowsCalls = {
  eventSources: () => req<EventSource[]>("GET", "/api/event-sources"),
  upsertEventSource: (body: Record<string, any>) => req<EventSource>("POST", "/api/event-sources", body),
  deleteEventSource: (sourceId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/event-sources/${enc(sourceId)}`),
  setEventSourceSecret: (sourceId: string, secret: string) =>
    req<{ source_id: string; has_secret: boolean; secret_hint: string }>(
      "PUT",
      `/api/event-sources/${enc(sourceId)}/secret`,
      { secret },
    ),
  clearEventSourceSecret: (sourceId: string) =>
    req<{ source_id: string; has_secret: boolean }>("DELETE", `/api/event-sources/${enc(sourceId)}/secret`),
  busEvents: (params?: { event_type?: string; source_id?: string; limit?: number }) =>
    req<BusEvent[]>("GET", `/api/bus-events${qs({ ...params, limit: params?.limit || undefined })}`),
  workflows: (params?: { scope?: string; space_id?: string }) =>
    req<WorkflowAgent[]>("GET", `/api/workflows${qs(params)}`),
  createWorkflow: (body: Record<string, any>) => req<WorkflowAgent>("POST", "/api/workflows", body),
  patchWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>("PATCH", `/api/workflows/${enc(workflowId)}`, body),
  deleteWorkflow: (workflowId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/workflows/${enc(workflowId)}`),
  instantiateWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>("POST", `/api/workflows/${enc(workflowId)}/instantiate`, body),
  runWorkflow: (workflowId: string, input = "") =>
    req<WorkflowRun>("POST", `/api/workflows/${enc(workflowId)}/run`, { input }),
  workflowRuns: (workflowId: string, limit = 25) =>
    req<WorkflowRun[]>("GET", `/api/workflows/${enc(workflowId)}/runs${qs({ limit })}`),
  workflowState: (workflowId: string) =>
    req<WorkflowStateEntry[]>("GET", `/api/workflows/${enc(workflowId)}/state`),
  digest: (params?: { min_score?: number; status?: string; limit?: number }) =>
    req<DigestResponse>("GET", `/api/digest${qs({ ...params, limit: params?.limit || undefined })}`),
  updateDigestItem: (itemId: string, status: "active" | "saved" | "dismissed" | "acted") =>
    req<{ ok: boolean; item_id: string; status: string }>("PATCH", `/api/digest/${enc(itemId)}`, { status }),
};
