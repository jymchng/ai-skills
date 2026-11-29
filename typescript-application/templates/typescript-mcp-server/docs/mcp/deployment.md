# Deployment

Two ways to ship an MCP server, and they are different products:

- **stdio** is distributed as a program the user's client runs locally. There is nothing to
  host.
- **Streamable HTTP** is a network service you host and secure.

## stdio: distribute the program

`package.json` declares `bin` (`typescript-mcp-server` pointing at `dist/index.js`, which
has the shebang and executable bit). The package is marked `"private": true`, so
`npm publish` refuses it. To publish, rename the package, remove `private`, and decide
what `files` should ship; none of that is done for you and nothing here publishes
anything. Users then reference it from their client configuration with a command and
arguments ([development.md](development.md)).

## HTTP: the container

```bash
docker build -t typescript-mcp-server .
docker run --rm -p 3000:3000 \
  -e AUTH_MODE=jwt \
  -e JWT_ISSUER=https://auth.example.com \
  -e JWKS_URI=https://auth.example.com/.well-known/jwks.json \
  -e PUBLIC_URL=https://mcp.example.com/mcp \
  -e ALLOWED_HOSTS=mcp.example.com \
  typescript-mcp-server
```

The `Dockerfile` has three stages: **build** (all dependencies, `pnpm build`),
**prod-deps** (`pnpm install --prod`), and **runtime**, which copies only `node_modules`
and `dist/`. The runtime image runs `node dist/http.js` as the unprivileged `node` user
with `NODE_ENV=production`, `HOST=0.0.0.0` and `PORT=3000`. Its `HEALTHCHECK` fetches
`/health` using the Node runtime already in the image.

Validated for this template: the image builds from a clean copy, starts, reports
`healthy`, runs as UID 1000, answers `/health` with 200, answers an unauthenticated
`/mcp` request with 401 and a `WWW-Authenticate` challenge, and exits 0 on `docker stop`.

### Configuration you must set in production

| Variable                 | Why                                                                             |
| ------------------------ | ------------------------------------------------------------------------------- |
| `AUTH_MODE=jwt`          | The image binds `0.0.0.0`; the server refuses to start unauthenticated there    |
| `JWT_ISSUER`, `JWKS_URI` | Where tokens come from and how they are verified                                |
| `PUBLIC_URL`             | The URL clients use for `/mcp`; tokens must be issued for exactly this audience |
| `ALLOWED_HOSTS`          | The public host name(s). Without it, a request with your real `Host` gets 403   |

Pass secrets through your platform's secret store, not `docker run -e` history or image
layers. The image contains no `.env` (`.dockerignore` excludes it). This server holds no
secrets of its own: the JWKS endpoint is public.

### Behind a reverse proxy or gateway

- Terminate TLS in front of the container; the server speaks plain HTTP.
- The `Host` header the server sees must be in `ALLOWED_HOSTS`. If the proxy rewrites
  `Host` to an internal name, either preserve the original or allow-list the internal one.
- Probes may use the container IP: `/health` skips the Host check for that reason.
- MCP responses can be event streams. Disable response buffering for `/mcp` in the proxy,
  and keep proxy timeouts at least as long as `REQUEST_TIMEOUT_MS`.
- The rate limiter counts in process memory, per instance. With more than one replica each
  enforces its own limit and a restart resets it; implement the `RateLimiter` interface
  against a shared store, or limit at the gateway, if you need a global limit.

### Shutdown

On `SIGTERM` (what orchestrators send) the server stops accepting connections, aborts
in-flight exchanges, waits up to 10 seconds for sockets to drain, force-closes the rest and
exits 0. Node is PID 1 in the container and handles the signal itself, so no init process
is needed. Set your platform's termination grace period above 10 seconds.

## Cloudflare Workers and Wasmer Edge: what to expect

Checked against the vendors' documentation on 2026-11-29. **Nothing in this template was
run on either platform.** Treat this section as a map of the limits, not a tested recipe.

**stdio cannot run on either.** A stdio server is a local child process of the client.
Neither platform gives an app a process whose stdin and stdout a client owns; Cloudflare's
documentation presents stdio as the transport for local connections and Streamable HTTP as
the one for remote servers, and on Workers `node:child_process` exists only as a stub
whose methods throw. Use the HTTP transport there.

**The HTTP path is the portable part, but not as shipped.** `createHttpApp()` returns a
web-standard `fetch(Request): Promise<Response>` and has no dependency on `node:http`; only
`src/server/transports/node-server.ts` and `src/bootstrap/run-http.ts` do (listening,
signals, `process.exit`). To run elsewhere you would write a new entry that builds the
dependencies and calls `app.fetch`. Open questions you must test yourself:

- **Cloudflare Workers** run a V8 isolate, not Node. Cloudflare documents its own MCP
  hosting for Streamable HTTP through the Agents SDK (`createMcpHandler`), which takes a
  server factory like this one. Node built-ins need the `nodejs_compat` flag (default for
  compatibility dates from 2026-08-04). Whether pino, `jose` remote key sets and this
  template's code run unchanged under `workerd` is untested here. Workers also do not keep
  in-process state across requests the way a long-lived server does, so the in-memory
  rate limiter and note store would not behave as described.
- **Wasmer Edge** runs app instances that are stateless and short-lived, and its
  JavaScript path targets WinterCG-style service workers (WinterJS), which implement web
  APIs rather than Node's. A conventional Node HTTP server is not a drop-in fit; a
  fetch-handler entry is the candidate. Its WinterJS runtime is documented as being
  superseded, so confirm the current JavaScript story before committing to it.

If you only need a hosted MCP server, a container host running this image is the path that
was validated.
