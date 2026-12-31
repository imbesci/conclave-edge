# conclave-edge

The edge of Conclave: the web app people use, and the API their browsers call. The edge decides one thing itself,
membership; everything else is core's (scope, per-viewer message filtering, flow checks, approvals) or the agents'
(running tasks).

Writing code here? Follow [AGENTS.md](AGENTS.md).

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
- **Running agents** (Admin > Platform, for `runs.manage`): every run that goes on in the firm, those that seem to hang
  first, and a way to stop one. A run shows "No news" after 10 minutes without a new step, which may be one long step, and
  "Not responding" or "Not started yet" when no worker has held it for 5; one that waits for a person is none of these. Prompts and names of rooms the admin couldn't open
  stay hidden. The person whose run is stopped is told who did it and why.
- **Questions**: an agent that can't sensibly go on may ask, with a card for a yes or no, a choice, an order, a number, some
  text, assumptions to confirm, or several of these at once. Anyone in the room who may read the question can answer, and
  the first answer counts. The run waits up to three days. An answer is never an approval. Only runs started from the
  conversation in the web app ask, by a page that says it can show questions (`can_ask`). Runs from Teams and
  revisions of a file don't; scheduled ones and workflows assume and say so. Admins turn it off under Features.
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
| `GET /api/admin/runs`, `POST /api/admin/runs/{task}/stop` | Every run that goes on; stop any of them (`runs.manage`) |
| `GET /api/approvals`, `POST /api/approvals/{id}` | Your pending approvals; decide (requester only), which also wakes the agent |
| `POST /api/questions/{id}/answer` | Answer an agent's question, which also wakes the agent; 409 says who was first |
| `GET /api/spaces/{id}/artifacts`, `GET /api/artifacts/{id}` | Files; download after a flow check for you |
| `GET /api/citations` | What a source said when an answer read it (passage, SQL row/aggregate, CRM note, or sandbox cell), for the reader who points at or opens its number |
| `GET/POST/PATCH/DELETE /api/channel-bindings`, `/confirm-link`, `/rotate-secret` | Teams channel bridges & self-confirmed external identity links |
| `POST /api/bridges/{provider}/webhook` | HMAC-SHA256 + replay-protected interactive Adaptive Card callbacks |

| `/api/access/roles` | Roles as sets of permissions; give them for the firm or one division |
| `GET /api/spend`, `PUT /api/spend/caps` | Cost by month, division, person and model; monthly caps |
| `POST /api/spaces/{id}/close`, `/reopen`, `GET /record.zip` | Make a room read-only; take a copy of what you can read in it |
| `/api/file-sources`, `POST /api/spaces/{id}/files/from-source` | Browse SharePoint, OneDrive and network folders; copy a file into a room |

A space you aren't in answers 404, the same as one that doesn't exist.

## Files

**Scanned documents** are read on this machine, in a separate process that is given no secrets (`uploads/scanned_pages.py`). Where
each line is on the page is kept, so a citation is highlighted on the scan. `CONCLAVE_READ_SCANS=0` turns it off.
Reading stops after `CONCLAVE_SCAN_MINUTES` (30) for one file, and the file says which pages are missing.

**SharePoint and OneDrive.** Register an app in Microsoft Entra ID with the redirect address
`<where people open Conclave>/connect/files` (type: Web) and the delegated permissions `User.Read`, `Files.Read.All`,
`Sites.Read.All` and `offline_access`; then add it under Admin > Connectors. Everybody signs in as themselves, so they see
what Microsoft lets them see. Set `CONCLAVE_PUBLIC_URL` when the edge can't tell its own address from requests.

**Network folders** are mounted where the edge runs and named in `CONCLAVE_FILE_SHARE_ROOTS` (separated by `:`). An admin
offers one, or a folder inside it, and must say which groups may use it: the edge reads it as itself, so the share's own
permissions don't tell people apart.

A file brought in is a copy. Changes and deletions at the source don't reach it.

## Home

People land on `/board`: an ask box and their widgets. A widget is a recipe (which question to ask of the warehouse, and
which block shows the answer), never code, so there is nothing in it to run. Core checks it and keeps it (the `widgets`
folder there); the agents API reads the data with the person's own access and no model (`widgets.ts` there); the browser draws one
of five blocks. A widget is read again while the page is open and its data is older than it should be. When a read fails the
last figures stay, with their age and the reason. Under Preferences somebody can start in their chats instead, and an admin
can turn the page off (`board` under Features).

## Pages

A page is a web page somebody (or their agent) published from a session, at `/a/<id>`. Core decides who may open it; see the
head of `pages/router.py` there. Its HTML is code nobody reviewed, so it never runs as part of the app: `/page-content/<ticket>`
serves it to a sandboxed frame, with headers that give it no origin, cookies, storage or network (`routes/pages.py`).
`tests/pages/test_shared_pages.py` tries every known way out in Chrome. Two limits: Safari ignores `Connection-Allowlist`, so there
a page can still make the browser connect to another host (`<link rel=preconnect>`), though not read from it. And pages share
the app's address; before Conclave is open to the internet, give `/page-content/` a domain of its own as a second wall.

A page can use a fixed set of libraries (three.js, PDF.js, D3 and others): `<script src="conclave:three@0.188.0"></script>`. Their
code is in this repository (`edge_api/page_libs`) and is put into the page as it is served, so nothing is loaded from outside and
the seal stays as it is. To add or upgrade one: change `page-libs/libs.mjs` or `package.json`, run `pnpm build` there, add a use of it
to that test, deploy, and then name it in core's `pages/libraries.py` and the `pages.publish` tool. Files of older
versions stay, as published pages use them.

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
cd web && pnpm install && pnpm start     # Vite dev server on http://localhost:5173, proxies /api to :8080
```

The web app is React 19 with Vite and Tailwind CSS. `pnpm build` puts it in
`web/dist/browser`, which the API serves; the Docker image does both.
