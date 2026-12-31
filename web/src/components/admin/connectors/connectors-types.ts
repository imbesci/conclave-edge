export type ConnectorForm = {
  server_id: string;
  display_name: string;
  url: string;
  description: string;
  instructions: string;
  access_mode: "read_only" | "read_write";
  auth_type: "broker_jwt" | "bearer_secret" | "user_oauth" | "none";
  allow_shared_room_reads: boolean;
  enabled: boolean;
  rollout_scope: "global" | "divisions" | "spaces";
  allowed_divisions: string[];
  allowed_spaces: string[];
  replay_safe_tools: string[];
  read_only_tools: string;
  label_groups: string;
  is_public_data: boolean;
  timeout_seconds: string;
};

export type SignIn = ConnectorForm["auth_type"];
