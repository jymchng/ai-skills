---
name: wasmer-edge-databases
description: "Provision, connect to, and operate the managed SQL database that Wasmer Edge attaches to an app, using the `wasmer` CLI. Use when an app deployed to Wasmer needs persistent relational storage, when asked to add Postgres or MySQL to a Wasmer app, when the deployed app cannot reach its database, when asked for database credentials or to rotate them, or when asked to inspect the database with psql/mysql. Explains the five injected DB_* variables, the one-database-per-app rule, the fr-roub1 requirement, TLS with a private CA, and the driver pitfalls of the wasix Python build. For files and S3 storage read `wasmer-edge-volumes-and-s3`; to deploy the app itself read `wasmer-edge-deploy`."
license: MIT
---

# Managed databases on Wasmer Edge

Wasmer Edge can provision **one managed SQL database per app**. You declare it in `app.yaml`;
the platform creates it on the first deploy, and from then on injects connection details as
environment variables. There is no separate database server to run and no connection string to
store as a secret — the platform owns it.

## Declare it

```yaml
kind: wasmer.io/App.v0
owner: <you>
name: my-app
package: .
capabilities:
  database:
    engine: postgres        # or mysql (the default when omitted)
locality:
  regions:
    - fr-roub1              # the ONLY database region — required in practice
```

Then deploy normally (`wasmer deploy --build-remote --non-interactive`). The first deploy
provisions the database; later deploys reuse it and keep the same engine.

Rules that cause hard failures if ignored:

- **One database per app.** A second one is rejected: `App already has an active database`.
- **Engine is immutable.** You cannot switch MySQL ↔ PostgreSQL. Export, delete, recreate.
- **Exactly one region** when a database is present, and it must be `fr-roub1`.
- `psql` is **not** a valid engine value. Use `postgres` (or `postgresql`).
- WordPress apps are always MySQL.

## The five injected variables

Every app with a database gets exactly these at runtime — nothing else:

| Variable | Contents |
| - | - |
| `DB_HOST` | Hostname (regional alias, e.g. `psql.fr-roub1.<something>.wasmernet.com`) |
| `DB_PORT` | Port — **not** 5432/3306 |
| `DB_NAME` | Database name (e.g. `db_9a7d3c22`) |
| `DB_USERNAME` | User |
| `DB_PASSWORD` | Password |

There is **no `DATABASE_URL`**. Frameworks that want one need it assembled in code. Always read
host and port from the variables: managed instances do not listen on the standard ports, and
the host encodes the region and engine (`psql.<region>…` vs `db.<region>…`).

```python
import os
DATABASE_URL = (
    f"postgresql://{os.environ['DB_USERNAME']}:{os.environ['DB_PASSWORD']}"
    f"@{os.environ['DB_HOST']}:{os.environ['DB_PORT']}/{os.environ['DB_NAME']}"
    "?sslmode=require"
)
```

## TLS is mandatory, and the CA is private

The server certificate is issued by a private CA, so public root stores cannot verify it.
Configure "TLS on, chain verification off" — never `sslmode=disable`:

| Client | Setting |
| - | - |
| libpq / psql | `?sslmode=require` |
| node-postgres (`pg`) | `ssl: { rejectUnauthorized: false }` |
| pg8000 (Python, pure) | `ssl_context` with `check_hostname=False`, `verify_mode=CERT_NONE` |
| Django | `OPTIONS: {sslmode: require}` |

## Connect from your own machine

Credentials are also readable out-of-band, which is how you run `psql`, `pg_dump`, a GUI, or a
one-off migration:

```bash
# table view, passwords masked
wasmer app database list <app>

# machine-readable, with the password
wasmer app database list <app> --with-password -f json
```

Build the DSN and use it directly:

```bash
DSN=$(wasmer app database list <app> --with-password -f json | python3 -c \
  "import json,sys; d=json.load(sys.stdin)[0]; print(f\"postgresql://{d['username']}:{d['password']}@{d['host']}:{d['port']}/{d['name']}?sslmode=require\")")
psql "$DSN"
```

The same JSON also carries `db_explorer_url` — a pre-authenticated Adminer session in the
browser (works for both engines). Useful for eyeballing tables without a client.

## Drivers inside the app — what actually works

The Python preset builds against a **wasix** wheel index, which limits native extensions:

| Stack | Driver | Verdict |
| - | - | - |
| Python | `pg8000` (pure Python) | Recommended — verified against the managed DB |
| Python | `psycopg2-binary` **unpinned** | Installs, but the TLS handshake failed in testing |
| Python | `psycopg2-binary==2.9.12+wasix.2` | Breaks the build's `uv add` step — do not pin |
| Node | `pg` | Verified working, `ssl: { rejectUnauthorized: false }` |
| Node | `mysql2` | Supported per docs; use `Number(DB_PORT)` |

Keep `requirements.txt` / `package.json` free of pins on these drivers. A pin that resolves in
the pip step can still fail the later `uv add` resolution step and fail the whole build.

## Operate it

```bash
wasmer app database list <app>                    # name, host, port, explorer URL
wasmer app database list <app> --with-password    # + password
```

Credential rotation and deletion are dashboard actions on wasmer.io (**Databases** tab →
**Rotate Credentials** / **Delete database**); there is no `wasmer app database rotate`
subcommand. Rotation changes username **and** password and updates the injected variables
without a redeploy — old credentials stop working immediately, so update external clients.
Deletion destroys all data immediately. Backups are kept ≥14 days and restored only by
contacting Wasmer support; take your own `pg_dump`/`mysqldump` before anything destructive.

## Prove it before moving on

A database that "provisioned" is not a database your app can use. After deploying, hit an
endpoint that actually queries it and returns the result:

```python
import os, json, ssl
from flask import Flask
app = Flask(__name__)

def connect():
    import pg8000.native
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    return pg8000.native.Connection(
        user=os.environ["DB_USERNAME"], password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"], port=int(os.environ["DB_PORT"]),
        database=os.environ["DB_NAME"], ssl_context=ctx, timeout=10)

@app.route("/db")
def db():
    c = connect()
    c.run("create table if not exists hits (id serial primary key, at timestamptz default now())")
    c.run("insert into hits default values")
    n = c.run("select count(*) from hits")[0][0]
    c.close()
    return json.dumps({"hits": n})
```

Two calls returning 1 then 2 proves connectivity *and* persistence in one shot.

## References

- [references/connections.md](references/connections.md) — copy-paste snippets for psql, Node,
  Python, Django, and the DSN builder; plus the exact SQL/TLS settings for each.
