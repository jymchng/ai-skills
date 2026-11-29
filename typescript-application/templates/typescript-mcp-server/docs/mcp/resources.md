# Resources

Resources are context the host application attaches for the model, as opposed to tools,
which the model decides to call. Registered in `src/server/resources/index.ts`.

| Resource          | URI            | MIME type          | Contents                                                |
| ----------------- | -------------- | ------------------ | ------------------------------------------------------- |
| `app-info`        | `app://info`   | `application/json` | Server name and version, plus the list of resource URIs |
| `note` (template) | `notes://{id}` | `application/json` | One note (id, title, body, tags, timestamps) as JSON    |

`notes://{id}` is a resource template. Its `list` callback enumerates up to 50 notes as
concrete `notes://<uuid>` resources, so a client can show them without knowing ids.

## Reading a note

`resources/read` with `notes://00000000-0000-4000-8000-000000000001` returns the seeded
`Welcome` note.

The `{id}` variable is untrusted input. The handler accepts only a UUID
(`NoteIdSchema`); anything else, including `../../etc/passwd`, encoded separators or
query-string tricks, is not "sanitised" but cannot be represented, and fails with a
protocol `InvalidParams` error (`-32602`, "Note ids are UUIDs."). A syntactically valid id
that does not exist fails with the SDK's resource-not-found error. A URI that matches no
registered resource, such as `file:///etc/passwd`, is rejected by the SDK.

Resource callbacks have no `isError` channel, which is why these are protocol errors
addressed to the host rather than tool-style results addressed to the model.

## Adding a resource

Register it in `registerResources()`. Prefer a template with a validated variable over a
free-form URI, and keep an explicit allow-list of what a URI can name. If a resource can
read files, resolve the path against a fixed root and reject anything that escapes it;
this template avoids the problem by never mapping URIs to paths.
