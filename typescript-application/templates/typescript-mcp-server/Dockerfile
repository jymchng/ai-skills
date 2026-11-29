# syntax=docker/dockerfile:1
#
# Streamable HTTP MCP server. The stdio entry (`dist/index.js`) is not run from a
# container: a stdio server is launched by its client as a child process.

ARG NODE_VERSION=26

# ---- build: full dependency set, compile with tsup --------------------------------
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
# Keep this equal to `packageManager` in package.json (Node 25+ no longer bundles corepack).
RUN npm install --global pnpm@11.15.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json tsup.config.ts ./
COPY src ./src
RUN pnpm build

# ---- prod-deps: runtime dependencies only ------------------------------------------
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
RUN npm install --global pnpm@11.15.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile --prod

# ---- runtime ------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# The node image ships an unprivileged `node` user.
USER node
EXPOSE 3000
# Probes /health with the Node runtime already in the image; no curl needed.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Node is PID 1 and handles SIGTERM itself (see src/bootstrap/run-http.ts), so no init shim is needed.
CMD ["node", "dist/http.js"]
