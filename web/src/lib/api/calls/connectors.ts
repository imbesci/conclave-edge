import type { CatalogServer } from "@/lib/agents/tool-choice";
import { enc, qs, req } from "@/lib/http/request";
import type {
  ChannelBinding,
  ChannelDelivery,
  ConnectorConfig,
  ConnectorRefreshResult,
  UserConnectorConnection,
} from "../types/connectors";

export const connectorsCalls = {
  connectors: () => req<ConnectorConfig[]>("GET", "/api/connectors"),
  saveConnector: (body: Record<string, any>) => req<ConnectorConfig>("POST", "/api/connectors", body),
  deleteConnector: (serverId: string) =>
    req<{ deleted: boolean; server_id: string }>("DELETE", `/api/connectors/${enc(serverId)}`),
  setConnectorSecret: (serverId: string, token: string, reason = "Updated connector bearer secret") =>
    req<{
      server_id: string;
      has_secret: boolean;
      secret_hint: string;
      updated_by?: string | null;
      updated_at?: string | null;
    }>("PUT", `/api/connectors/${enc(serverId)}/secret`, { token, reason }),
  deleteConnectorSecret: (serverId: string) =>
    req<{ server_id: string; has_secret: boolean; secret_hint: string }>(
      "DELETE",
      `/api/connectors/${enc(serverId)}/secret`,
    ),
  refreshConnector: (serverId: string) =>
    req<ConnectorRefreshResult>("POST", `/api/connectors/${enc(serverId)}/refresh`, {}),
  myConnectorConnections: () => req<UserConnectorConnection[]>("GET", "/api/connectors/my-connections"),
  setMyConnectorToken: (serverId: string, token: string, expiresAt?: string) =>
    req<{ server_id: string; connected: boolean; key_hint: string }>(
      "PUT",
      `/api/connectors/${enc(serverId)}/my-token`,
      { token, ...(expiresAt ? { expires_at: expiresAt } : {}) },
    ),
  clearMyConnectorToken: (serverId: string) =>
    req<{ server_id: string; connected: boolean }>("DELETE", `/api/connectors/${enc(serverId)}/my-token`),
  toolCatalog: () => req<CatalogServer[]>("GET", "/api/tool-catalog"),
  channelBindings: (spaceId?: string) =>
    req<ChannelBinding[]>("GET", `/api/channel-bindings${qs({ space_id: spaceId })}`),
  createChannelBinding: (body: Record<string, any>) =>
    req<ChannelBinding>("POST", "/api/channel-bindings", body),
  patchChannelBinding: (id: string, body: Record<string, any>) =>
    req<ChannelBinding>("PATCH", `/api/channel-bindings/${id}`, body),
  deleteChannelBinding: (id: string) => req<{ deleted: boolean }>("DELETE", `/api/channel-bindings/${id}`),
  confirmChannelLink: (id: string, externalUserId: string) =>
    req<{ confirmed: boolean }>("POST", `/api/channel-bindings/${id}/confirm-link`, {
      external_user_id: externalUserId,
    }),
  rotateChannelSecret: (id: string) =>
    req<{ binding_id: string; signing_secret: string }>(
      "POST",
      `/api/channel-bindings/${id}/rotate-secret`,
      {},
    ),
  channelDeliveries: (id: string) => req<ChannelDelivery[]>("GET", `/api/channel-bindings/${id}/deliveries`),
};
