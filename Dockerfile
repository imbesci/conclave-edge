# The edge: the web app (built here) served by the edge API.
FROM node:22-slim AS web
RUN corepack enable
WORKDIR /web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
COPY packages packages
COPY services services
RUN uv sync --frozen --no-default-groups --all-packages --no-editable

FROM python:3.13-slim
RUN useradd --uid 10001 --create-home conclave
COPY --from=build --chown=conclave /app/.venv /app/.venv
COPY --from=web --chown=conclave /web/dist/browser /app/web
WORKDIR /app
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 HOST=0.0.0.0 CONCLAVE_WEB_DIR=/app/web CONCLAVE_EDGE_AUTH=alb
USER 10001
EXPOSE 8080
CMD ["edge-api"]
