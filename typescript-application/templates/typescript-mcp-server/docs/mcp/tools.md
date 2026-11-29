# Tools

Six tools, registered in `src/server/tools/`. Every input is a Zod `strictObject`: unknown
properties are rejected rather than silently dropped. Every tool has an output schema, and
successful results carry the value both as `structuredContent` and as JSON text.

| Tool            | Input                                 | Output                                                    | Hints (read-only / destructive / idempotent) | Scope         |
| --------------- | ------------------------------------- | --------------------------------------------------------- | -------------------------------------------- | ------------- |
| `server_status` | none                                  | `status`, `name`, `version`, `uptimeSeconds`, `noteCount` | yes / no / yes                               | token scopes  |
| `search_notes`  | `query?`, `tag?`, `limit?`, `cursor?` | `notes[]` (summaries), `nextCursor?`                      | yes / no / yes                               | token scopes  |
| `get_note`      | `id` (UUID)                           | one full note                                             | yes / no / yes                               | token scopes  |
| `create_note`   | `title`, `body`, `tags?`              | the stored note with its generated id                     | no / no / **no**                             | `notes:write` |
| `delete_note`   | `id` (UUID)                           | `deleted: true`, `id`                                     | no / **yes** / yes                           | `notes:write` |
| `reindex_notes` | `delayMs?` (0-1000)                   | `indexed`, `total`, `cancelled`                           | no / no / yes                                | token scopes  |

All six set `openWorldHint: false`: none reaches outside this server. "Token scopes" means
the scopes every authenticated request must carry (`REQUIRED_SCOPES`, default `mcp`).

## Limits (from `NOTE_LIMITS` in the domain)

| Field    | Limit                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------- |
| `title`  | 1-120 characters after trimming                                                                     |
| `body`   | up to 10 000 characters                                                                             |
| `tags`   | up to 10, each up to 32 characters, `^[a-z0-9][a-z0-9-]*$`; duplicates collapse and case is lowered |
| `query`  | up to 200 characters                                                                                |
| `limit`  | 1-50, default 10                                                                                    |
| `cursor` | up to 64 characters, opaque                                                                         |

Beyond the per-field limits, the server factory sets `maxToolInputElements: 1000` and the
HTTP entry caps the request body (`MAX_REQUEST_BYTES`).

## Behaviour worth knowing

- **Pagination.** `search_notes` returns summaries (no bodies), newest first. If
  `nextCursor` is present, pass it back as `cursor`. Cursors are opaque; a forged one is an
  error, not a crash.
- **Not idempotent.** `create_note` twice makes two notes. Its description says not to
  retry after a success.
- **Destructive.** `delete_note` is permanent and reports an unknown id as an error. Its
  description tells the model to confirm with the user first; that is guidance, not
  enforcement. Clients may ignore annotations, so enforcement is the scope check.
- **Long-running work.** `reindex_notes` sends `notifications/progress` when the client
  supplied a progress token, and stops early when the request is cancelled, returning
  `cancelled: true` with how far it got.

## Errors

Failures are returned as results with `isError: true`, written so a model can recover:

- A schema violation returns the validation message.
- A domain failure (`No note with id "..."`, an invalid tag, a forged cursor) returns the
  domain message verbatim.
- Anything unexpected returns `Internal error. Quote reference <uuid> when reporting
this.`; the full error is logged to stderr with the same reference.

## Permissions

Over HTTP with `AUTH_MODE=jwt`, `create_note` and `delete_note` require `notes:write` in
the token. A caller without it receives HTTP `403` with
`WWW-Authenticate: Bearer error="insufficient_scope"` naming the missing scope, so a
client can re-authorise. Over stdio and with `AUTH_MODE=none` there is no authenticated
caller, so no scope is checked. See [authentication.md](authentication.md).
