# conclave-chat-adapter

Separate service that connects Conclave to Microsoft Teams. Its public webhook endpoints and its
credentials stay apart from `edge-api`, and `conclave-core` confines its service account (`conclave-chat-adapter`)
strictly to `/v1/chat/*`.

It is completely off until its credentials are configured. No message bodies are written to logs.

## Microsoft Teams setup

1. Register an **Azure Bot** (Single Tenant recommended for firm deployments) and enable the **Microsoft Teams**
   channel.
2. Set the Bot Messaging Endpoint to `https://<adapter-host>/teams/messages`.
3. Create a client secret on the Bot's Entra App Registration and upload a Teams app manifest referencing the
   Bot ID (personal and team scopes).
4. Configure:
   - `CONCLAVE_TEAMS_APP_ID` — Microsoft App (Client) ID
   - `CONCLAVE_TEAMS_APP_PASSWORD` — Client secret
   - `CONCLAVE_TEAMS_TENANT_ID` — Entra Tenant ID (required for Single Tenant bots)
   - `CONCLAVE_TEAMS_BOT_NAME` — Optional display name shown in Admin (default `Conclave`)

## Core & shared settings

- `CONCLAVE_SESSION_URL` — Core `session-svc` base URL (default `http://localhost:8101`)
- `CONCLAVE_SERVICE_AUTH` — `k8s` (projected ServiceAccount token) or `static` (local dev)
- `CONCLAVE_PUBLIC_URL` (on `conclave-core`) — Public Conclave web URL for deep links and account linking
- `PORT` — HTTP listen port (default `8085`)

## Account linking & governance

- Unlinked Teams users receive only a one-time link to `/connect/<provider>#<token>`. After signing in to
  Conclave they receive a 6-digit code to send back in a direct message, so forwarded links connect nothing.
- Channel answers and approval cards are checked again by `conclave-core` (`teams/chat/visibility.py`) immediately before sending.
- Approve/Decline buttons work in Teams only when the platform admin enables outside decisions for that
  channel **and** the approval policy owner enables outside decisions on that policy.
