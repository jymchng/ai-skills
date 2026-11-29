# Development

## Setup

Node.js 24 or newer (`.node-version` pins 26) and pnpm 11 (`packageManager` in
`package.json`).

```bash
pnpm install
pnpm build
```

pnpm 11 blocks dependency build scripts until approved; `pnpm-workspace.yaml` approves only
`esbuild`, which `tsup` needs.

## Run

| Command           | What it runs                                        |
| ----------------- | --------------------------------------------------- |
| `pnpm dev`        | stdio entry from source, restarting on change (tsx) |
| `pnpm dev:http`   | HTTP entry from source, restarting on change        |
| `pnpm start`      | built stdio entry                                   |
| `pnpm start:http` | built HTTP entry (loads no `.env`; see below)       |

The server reads `process.env` only. To use a `.env` file, load it yourself:
`node --env-file=.env dist/http.js`.

## Try it without a client

The MCP Inspector, pinned to a verified version, from a built checkout:

```bash
pnpm mcp:inspect                                   # web UI on the built stdio server
```

Its CLI mode is scriptable and prints JSON. These were run against this template:

```bash
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli node dist/index.js --method tools/list
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli node dist/index.js --method resources/list
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli node dist/index.js --method prompts/list
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli node dist/index.js \
  --method tools/call --tool-name search_notes --tool-arg query=welcome
```

Against the HTTP entry (start it with `pnpm start:http` first):

```bash
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli \
  --transport http --server-url http://127.0.0.1:3000/mcp \
  --method tools/call --tool-name server_status
```

The Inspector's own `--help` lists `--header "Name: Value"` for sending a bearer token.

## Configure a client

Only Claude Code and the Inspector were checked against their current documentation. For
any other client use its documented stdio entry (command plus arguments) or HTTP entry
(URL plus headers) with the same values.

**Claude Code, stdio** (use an absolute path to your built file):

```bash
claude mcp add --transport stdio notes -- node /absolute/path/to/typescript-mcp-server/dist/index.js
```

or in a project `.mcp.json`, where an entry without `type` is a stdio server:

```json
{
  "mcpServers": {
    "notes": {
      "command": "node",
      "args": ["/absolute/path/to/typescript-mcp-server/dist/index.js"],
      "env": { "LOG_LEVEL": "warn" }
    }
  }
}
```

**Claude Code, Streamable HTTP** (`type` is required for URL entries; `streamable-http` is
accepted as an alias for `http`):

```bash
claude mcp add --transport http notes https://mcp.example.com/mcp \
  --header "Authorization: Bearer <token>"
```

```json
{
  "mcpServers": {
    "notes": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${NOTES_MCP_TOKEN}" }
    }
  }
}
```

`${VAR}` expansion in `.mcp.json` lets the file be committed while the token stays in the
environment. Check the connection with `claude mcp get notes`, or `/mcp` inside Claude Code.

## Adding a tool, resource or prompt

See "Adding a tool" in `AGENTS.md`. In short: business rules in `src/application`, the
protocol adapter in `src/server/tools/<name>.ts` with a strict schema, output schema and
annotations, a `guarded()` handler, registration in `src/server/tools/index.ts`, tests, and
an entry in [tools.md](tools.md).

## Pitfalls

- **Do not log to stdout** in anything the stdio entry loads. Use `deps.logger`.
- **`createServer()` runs per HTTP request.** Keep it free of I/O; build pools in
  `createDependencies()`.
- **Changing an exported type** such as `AppDependencies` ripples into test helpers in
  `tests/helpers/`.
- **SDK upgrades**: re-run `pnpm test:coverage` and the Inspector commands above.
