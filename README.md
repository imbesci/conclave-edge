# conclave-edge

The edge of Conclave: the web app people use, and the API their browsers call. The edge decides one thing itself,
membership; everything else is core's (scope, per-viewer message filtering, flow checks, approvals) or the agents'
(running tasks).

## The app

- **My workspace**: your own space; agents use everything you can access.
- **Private rooms**: you and the people you add. Agents use only data everyone in the room can access. A banner
  says so, and never names what's left out. When someone joins or leaves, agents restart for the people now there
  (a new epoch), and newcomers see the conversation from when they joined.
- **Division spaces**: joined by policy, listed only to people who qualify. Agents use data everyone who may join
  can access, so scope doesn't change as people come and go.
- **Asking the agents**: "Ask Conclave" (or a message starting with `@conclave`) starts a task pinned to the room's
  current epoch. Its card shows progress live, and the person who asked can stop it.
- **Approvals**: an agent's email waits for the person who asked. Only they see Approve and Decline; everyone else
  sees who it's waiting on.
- **Files**: artifacts agents export, downloadable by people who can read every source behind them.

Live updates come over a WebSocket per space; the edge polls core per viewer, so what each person receives is
filtered exactly as their own reads are.

## API

| Route | What it does |
|---|---|
| `GET /api/me`, `GET /api/people?q=` | You; the people directory (names only, never groups) |
| `GET/POST /api/spaces`, `GET /api/spaces/{id}` | Your spaces and joinable division spaces; start a room; a space you're in |
| `POST /api/spaces/{id}/join`, `/members`, `DELETE /members/me` | Join a division space; invite to a room; leave |
| `GET/POST /api/spaces/{id}/messages`, `WS /api/spaces/{id}/live` | Messages you may see; post; live updates |
| `POST /api/spaces/{id}/runs`, `GET /api/runs/{task}`, `POST /cancel` | Ask the agents; progress; stop (requester only) |
| `GET /api/approvals`, `POST /api/approvals/{id}` | Your pending approvals; decide (requester only), which also wakes the agent |
| `GET /api/spaces/{id}/artifacts`, `GET /api/artifacts/{id}` | Files; download after a flow check for you |
| `GET /api/citations` | Click-to-Verify Citation Drawer (passage, SQL row/aggregate, CRM note, or sandbox cell re-checked live) |
| `GET/POST/PATCH/DELETE /api/channel-bindings`, `/confirm-link`, `/rotate-secret` | Teams/Slack channel bridges & self-confirmed external identity links |
| `POST /api/bridges/{provider}/webhook` | HMAC-SHA256 + replay-protected interactive Adaptive Card / Slack Block Kit callbacks |

A space you aren't in answers 404, the same as one that doesn't exist.

## Sign-in

On AWS the ALB signs people in with the firm's OIDC provider and forwards a signed `x-amzn-oidc-data` JWT; the edge
verifies it against the ALB's public key, checks it came from this load balancer, and maps a claim
(`preferred_username` by default) to a principal. `CONCLAVE_EMAIL_DOMAIN` must name the firm's own sign-in domain(s);
anyone else is refused, and with several domains a person's id keeps its domain. Locally, `CONCLAVE_EDGE_AUTH=dev` with `CONCLAVE_EDGE_DEV_AUTH_OK=1`
takes the person from an `X-Conclave-User` header (or `?as=` on the WebSocket) and the app shows a picker. Dev sign-in
refuses to start without that second variable.

## Run

```sh
# API tests: a real core (from ../conclave-core) and a fake agents API. Needs Postgres on :5432.
uv sync --all-packages && uv run pytest

# The app against a running stack (conclave-platform's `make up`):
CONCLAVE_EDGE_AUTH=dev CONCLAVE_EDGE_DEV_AUTH_OK=1 PORT=8080 uv run edge-api
cd web && pnpm install && pnpm start     # Angular dev server on http://localhost:5173, proxies /api to :8080
```

The web app is Angular 22 (standalone components, signals, no zone.js). `pnpm build` puts it in
`web/dist/browser`, which the API serves; the Docker image does both.
