import type { ConnectorForm, SignIn } from "./connectors-types";

export const KNOWN_SERVERS = ["store1", "docs", "crm", "sandbox", "actions"];
export const EMPTY_CONN: ConnectorForm = {
  server_id: "",
  display_name: "",
  url: "",
  description: "",
  instructions: "",
  access_mode: "read_only",
  auth_type: "bearer_secret",
  allow_shared_room_reads: false,
  enabled: true,
  rollout_scope: "global",
  allowed_divisions: [],
  allowed_spaces: [],
  replay_safe_tools: [],
  read_only_tools: "",
  label_groups: "",
  is_public_data: false,
  timeout_seconds: "30",
};
export const SIGN_INS: { id: SignIn; label: string; short: string; about: string }[] = [
  {
    id: "bearer_secret",
    label: "One shared key",
    short: "Shared key",
    about:
      "You give Conclave a key once. It is kept encrypted and sent only to this server. Agents never see it, and nobody can read it back here.",
  },
  {
    id: "user_oauth",
    label: "Each person’s own key",
    short: "Each person’s own key",
    about:
      "There is no shared key. People add their own under Preferences, where it is kept encrypted, and agents reach only what that person can.",
  },
  {
    id: "broker_jwt",
    label: "No key: Conclave signs each call",
    short: "Signed by Conclave",
    about:
      "For a server you run. It checks a signature that lasts a few minutes, so there is no secret to hand over or replace.",
  },
  {
    id: "none",
    label: "No sign-in",
    short: "No sign-in",
    about: "Only for a server inside your own network that is open to Conclave.",
  },
];
export const SCOPES = {
  global: "Everybody",
  divisions: "Only some divisions",
  spaces: "Only some rooms",
} as const;
