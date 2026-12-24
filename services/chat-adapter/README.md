# conclave-chat-adapter

Separate service that connects Conclave to Slack and Microsoft Teams. Its public webhook endpoints and provider
credentials stay apart from `edge-api`, and `conclave-core` confines its service account (`conclave-chat-adapter`)
strictly to `/v1/chat/*`.

Both providers are completely off until their credentials are configured. No message bodies are written to logs.

## Slack setup

1. Create a Slack app in your workspace (**From scratch**).
2. Under **OAuth & Permissions → Bot Token Scopes**, add:
   - `app_mentions:read` — hear `@Conclave` questions in bridged channels
   - `chat:write` — post replies, notifications, morning briefs, and approval cards
   - `im:history`, `im:read`, `im:write` — receive and send direct messages
   - `users:read` — show a person's Slack display name when linking their account
3. Under **Event Subscriptions**, enable events, set the Request URL to `https://<adapter-host>/slack/events`, and
   subscribe to bot events: `app_mention`, `message.im`.
4. Under **Interactivity & Shortcuts**, enable interactivity and set the Request URL to
   `https://<adapter-host>/slack/interactions`.
5. Install the app to the workspace and configure:
   - `CONCLAVE_SLACK_BOT_TOKEN` — Bot User OAuth Token (`xoxb-...`)
   - `CONCLAVE_SLACK_SIGNING_SECRET` — Basic Information → Signing Secret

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

- Unlinked Slack/Teams users receive only a one-time link to `/connect/<provider>#<token>`. After signing in to
  Conclave they receive a 6-digit code to send back in a direct message, so forwarded links connect nothing.
- Channel answers and approval cards are checked again by `conclave-core`'s `bridge.py` immediately before sending.
- Approve/Decline buttons work in Slack or Teams only when the platform admin enables outside decisions for that
  channel **and** the approval policy owner enables outside decisions on that policy.
