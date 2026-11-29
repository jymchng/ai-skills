# syntax=docker/dockerfile:1

# Keep in step with .node-version. Node 26 is the Active LTS line.
ARG NODE_VERSION=26

# --- base: Node plus the exact pnpm the project declares -------------------------------
FROM node:${NODE_VERSION}-slim AS base
WORKDIR /app
# Corepack is no longer bundled with current Node releases, so install pnpm directly, at
# the version package.json pins in `packageManager` (single source of truth).
COPY package.json ./
RUN npm install --global --no-fund --no-audit \
      "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
ENV CI=true

# --- deps: every dependency, for the build ----------------------------------------------
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store

# --- build: compile to dist/ -------------------------------------------------------------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json tsup.config.ts ./
COPY src ./src
COPY scripts ./scripts
RUN pnpm build

# --- prod-deps: runtime dependencies only ------------------------------------------------
FROM base AS prod-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,target=/pnpm-store \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm-store

# --- runtime: no pnpm, no compiler, no dev dependencies, not root ------------------------
FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000

# Liveness only (/health never touches the database). Uses Node's own fetch so the image
# needs no curl.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Exec form, so node is PID 1 and receives SIGTERM directly; the app's shutdown handler
# drains requests and closes the pool. Run with `docker run --init` if the workload spawns
# child processes.
CMD ["node", "--enable-source-maps", "dist/index.js"]
