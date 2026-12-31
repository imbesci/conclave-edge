# Working in conclave-edge

What people see: the web app and the API in front of core. How it works is in the [README](README.md); this file is how to write code here.

## The rules

These rules are required for every change, whether a person or an agent makes it. Someone who has never seen this repo should find the right file from the folder names and understand it in one read.

**Files and folders**

- One file does one job, and its name says which. If you need "and" to describe it, split it.
- Aim for under 300 lines. Split a file before it reaches 500. Tests may be a little longer.
- Group by what the product does (`approvals/`, `documents/`), not by kind of code. When a folder has more than about 12 files, give the topics inside it folders of their own.
- Use plain, specific names. Never `utils`, `misc`, `common`, `helpers2`, `part1` or `new_`, and no abbreviation the product itself doesn't use.
- Import from the file that defines the thing. No re-export files and no compatibility aliases; when something moves, update every caller in the same change.

**Functions**

- One function is one step. Aim for under 40 lines, and split it before it reaches 100. `tests/house_rules` and `web/src/test/function-length.test.ts` fail at 100. Tests are not counted.
- A long job reads as a short list of named steps. Return early instead of nesting.
- State that several steps need is one named object, not ten parameters that travel together.
- Name each shared shape once and import it. Don't write the same type out twice.

**Comments**

- Don't write comments. Make the name or the structure say it instead.
- The exceptions are lines a tool reads (`# noqa`, `# fmt: skip`, `# type: ignore`, `// @ts-expect-error`) and configuration files and vendored libraries.

**Changes**

- Tidying and changing behaviour are separate commits. A tidying commit changes no result, message, route, log event or stored value.
- Leave no dead code, unused options or commented-out lines.
- Fix the rule break you touch; don't copy it because the file next door does it.
- When a file moves or is renamed, correct the README and this file in the same change.

## Where things go

| Path | What belongs there |
| --- | --- |
| `services/edge-api/src/edge_api/routes/` | The app's API, one topic per file |
| `services/edge-api/src/edge_api/` | What the routes use: sign-in, uploads, office files, the live relay |
| `services/chat-adapter/` | The Teams connection |
| `packages/conclave-edge-obs/` | Telemetry the services share |
| `page-libs/` | Builds the libraries that agent-made pages may load. The built files in `edge_api/page_libs/` are never edited by hand |
| `web/src/app/` | The shell: sign-in state, navigation, which screen shows |
| `web/src/components/<area>/` | One folder per screen or feature |
| `web/src/lib/<topic>/` | Code without a screen: API calls, formats, calculators, citations |
| `web/src/styles/` | Styles more than one area uses |
| `tests/<domain>/` | Tests of the Python services |

## Python

- Python 3.12, `ruff` with 110 columns. Type every function's parameters and result.
- A domain folder has `schemas.py` for request and response models, `router.py` for its routes, and plainly named modules for the work. A folder with several routers calls them `<topic>_router.py`. When the routes outgrow one file they go in `routes/`, one topic per file.
- A route is thin: it checks who is asking, calls one domain function and returns the result. SQL and rules live in the domain function.
- Modules that register things expose `add_<topic>_routes(router, …)` or `add_<topic>_tools(server, …)`. Nothing registers itself as a side effect of being imported, except where a package's `__init__.py` exists for that.
- A check raises one refusal exception that carries the reason. Don't pass error tuples around.
- Docstrings are allowed only where they earn their place: on a module or function whose purpose the name can't carry, and wherever a framework shows them (API descriptions, tool descriptions, command help). They are part of the program there, so changing one changes behaviour.

## Web app

- React 19 and TypeScript, formatted by Prettier with 110 columns.
- One main component per file, named like the component (`RoomSidePanel.tsx`). Small pieces that only it uses may sit beside it. Every other file is kebab-case (`send-queued-message.ts`).
- Inside a feature: components at the top, `hooks/` for hooks (`useOpenArtifact.ts`), `logic/` for functions that don't need React, `shared/` for what its subfolders share.
- A component draws. Loading and state go in a hook, and rules go in `logic/`, where they can be tested without a screen.
- More than four parameters means one options object with a named type. A hook that needs many refs takes them as one object (see `diagrams/canvas/useCanvasRefs.ts`).
- Import with `@/` across folders and `./` within one. No import cycles.
- Use the parts in `components/ui` and `components/affectui`. Don't add another UI kit, and don't use the browser's own `alert`, `confirm` or `prompt`.
- Tests sit beside the code (`Feed.test.tsx`). A large set goes in `<topic>-tests/` with a `setup.ts`.
- `src/styles.css` is only an ordered list of `@import` lines. **The order decides which rule wins**, so add a new file next to its neighbours and never sort the list. A feature's own styles sit in its folder.
- `src/lib/calculators/engine/` also runs in plain Node, for the test that compares it with core. Its imports are relative, end in `.ts` and use `import type` for types.

## Rules of this repo

- The API gives every request to core as the person who made it. Core decides who may see something; edge never does.

## Tests

- `tests/<domain>/[<subject>/]test_<topic>.py`, with the same domain names as the source.
- Shared helpers go in that folder's `helpers.py` and fixtures in its `conftest.py`. Import them absolutely: `from tests.<domain>.helpers import …`.
- A test passes alone and in any order. Each file starts from a clean core database (`tests/clean_database.py`), so never rely on what another file left behind.
- Patch a function where it is looked up, not where it is defined.

## Before you say it is done

```bash
# needs Postgres and ../conclave-core, see the README
uv sync --locked --all-packages
uv run ruff check .
uv run ruff format --check .
uv run pytest

cd web
pnpm install --frozen-lockfile
pnpm format
pnpm build
pnpm test
```

All of it must pass. If something can't be run, say so.
