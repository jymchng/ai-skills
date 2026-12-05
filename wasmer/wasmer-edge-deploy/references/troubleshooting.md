# Troubleshooting Wasmer Edge deployments

Real errors seen on this machine, what caused them, and the fix. Read the message literally:
most of these come from the backend, not from local parsing.

## Deploy-time failures

### `references a local package, but no wasmer.toml manifest was found`

`package: .` with no `--build-remote`. Add the flag (the remote builder supplies the manifest),
or write a `wasmer.toml` yourself.

### `No owner specified: use --owner <owner>` / `Cannot determine app name`

You ran with `--non-interactive` but `app.yaml` lacks `owner`/`name`. Fill both in, or pass
`--owner` and `--app-name`.

### `Unsupported database engine 'psql'. Supported engines: mysql, postgres.`

Backend validation. `postgres` and `postgresql` are accepted; `psql` is not.

### `Apps with databases must specify a single region.`

`locality.regions` lists more than one region while a database is configured. Reduce it to
`[fr-roub1]`.

### `Building failed: Could not find a version that satisfies the requirement <pkg>`

The Python preset installs against the wasix wheel index. Two usual causes:

- The package version you pinned does not exist as a wasix wheel. Leave it unpinned.
- You pinned a `+wasix.N` build. The first pip step accepts it but the following `uv add`
  step then fails with **"No solution found when resolving dependencies"** — pin nothing.

Swap to a pure-Python driver where possible (e.g. `pg8000` instead of a C extension).

### `Deployment failed: invalid input: invalid input: Build failed with exit code 1`

Generic wrapper. Scroll **up** in the streamed build log — the real compile/install error is
above this line.

### `invalid type: map, expected a Value::Tagged enum`

A `health_checks` entry without a YAML tag. It must be written `- !http` (with the `!`), not
`- http:`. Worse: once an app is deployed *with* a health check, `wasmer app get` on that app
can fail with this same message because the config does not round-trip through the backend.
If it happens, redeploy without `health_checks`, or query specific fields
(`wasmer app version list`, `wasmer app logs`) instead of the full record.

## Runtime failures

### Wasmer-branded `400 Unknown hostname` page

DNS for a freshly created app has not propagated. Wait and retry. Not an app bug.

### Wasmer-branded `500 Internal Server Error`, footer shows *Application: Error*

The edge reached your app and your app raised. Run `wasmer app logs <app> --max 100` and fix
the traceback. If the traceback is empty, make sure the code prints to **stderr** for WCGI
apps and that you catch `BaseException`, not just `Exception` — some wasix failures raise
`SystemExit`/abort-style errors that `except Exception` misses.

### App answers `/` but a route returns 500

Isolate in one deploy per hypothesis: does plain TCP egress work (`socket.create_connection`),
does the library import, does the connection handshake succeed? Add an endpoint per step that
returns the last successful step as JSON. That narrows "500" to a concrete layer fast.

### Managed Postgres connection fails from inside the app

- Use `DB_HOST`/`DB_PORT` verbatim: non-standard port, regional alias host.
- TLS is required and the CA is private: `sslmode=require` (libpq), `ssl:
  {rejectUnauthorized: false}` (node-postgres), `ssl_context` with `CERT_NONE` (pg8000).
- `psycopg2` from the Python preset failed the handshake in testing; **pg8000** and Node `pg`
  both worked. Reach for those first.

### Secrets changed but the app still sees the old value

Secrets require a redeploy to reach running instances. `wasmer app secret create` itself says
so. Run `wasmer deploy` again.

### Volume appears empty after rename

Renaming or removing a volume in `app.yaml` and redeploying **deletes its data**. Names are
identities. Add new volumes; don't rename live ones.

## CLI quirks

| Symptom | Cause |
| - | - |
| `wasmer app region list` hangs | Known on this machine; use the region table instead |
| `wasmer cron list <app>` → `unexpected argument` | It takes no app arg; run it in the app dir |
| `wasmer app version activate <app> <id>` → usage error | It takes only the `dav_…` id; run in the app dir |
| `app.yaml` gained `app_id`/`annotations` | The CLI persists deploy metadata; expected |
| `wasmer app get` prints a huge HTML body | That's the app's error page via curl, not the CLI; use `-f yaml` |
