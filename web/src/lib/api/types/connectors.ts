export type ConnectorCatalogTool = { name: string; description?: string };

export type ConnectorConfig = {
  server_id: string;
  display_name: string;
  url: string;
  description?: string;
  instructions?: string;
  access_mode?: "read_only" | "read_write";
  auth_type?: "broker_jwt" | "bearer_secret" | "user_oauth" | "none";
  oauth_config?: Record<string, any>;
  allow_shared_room_reads?: boolean;
  has_secret?: boolean;
  secret_hint?: string;
  catalog_tools?: ConnectorCatalogTool[];
  catalog_version?: number;
  catalog_synced_at?: string | null;
  catalog_error?: string;
  enabled: boolean;
  rollout_scope: "global" | "divisions" | "spaces";
  allowed_divisions: string[];
  allowed_spaces: string[];
  replay_safe_tools: string[];
  timeout_seconds: number;
  label_groups?: string[];
  is_public_data?: boolean;
  read_only_tools?: string[];
};

export type UserConnectorConnection = {
  server_id: string;
  display_name: string;
  description?: string;
  access_mode?: "read_only" | "read_write";
  allow_shared_room_reads: boolean;
  connected: boolean;
  expired: boolean;
  key_hint: string;
  expires_at?: string | null;
  connected_at?: string | null;
};

export type ConnectorRefreshResult = {
  ok: boolean;
  server_id: string;
  catalog_version: number;
  tools: ConnectorCatalogTool[];
  catalog_synced_at: string | null;
  error: string;
};

export type ChannelBinding = {
  binding_id: string;
  space_id: string;
  space_name?: string;
  space_kind?: string;
  division_id?: string | null;
  provider: "teams";
  external_channel_id: string;
  external_channel_name: string;
  webhook_url: string;
  signing_secret?: string;
  allowed_external_users: Record<string, string>;
  mapped_user_count?: number;
  confirmed_users?: string[];
  can_manage?: boolean;
  my_pending_links?: string[];
  my_confirmed_links?: string[];
  post_agent_answers: boolean;
  post_approvals: boolean;
  enabled: boolean;
  created_by: string;
  created_at: string;
};

export type ChannelDelivery = {
  delivery_id: string;
  binding_id: string;
  space_id: string;
  epoch: number;
  provider: "teams";
  kind: "agent_answer" | "approval_card" | "playbook_alert" | "approval_update";
  reference_id: string;
  card_payload: Record<string, any>;
  status: string;
  error?: string | null;
  created_at: string;
};
