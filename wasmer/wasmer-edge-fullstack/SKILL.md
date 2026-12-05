---
name: wasmer-edge-fullstack
description: "Build and deploy a complete full-stack application to Wasmer Edge — web server plus managed Postgres, a persistent volume exposed as S3, secret configuration, a post-deploy health job and CDN caching — using the `wasmer` CLI already authenticated on this machine. Use when asked to deploy a real app with a database and file storage to Wasmer, when a Wasmer deploy is half-working (app runs but cannot reach its database or storage), when asked for a verified end-to-end recipe rather than individual commands, or when choosing between the Python/Flask and Node/Express preset for a full-stack Wasmer app. Ends with a checklist that proves every capability works. Read the sibling skills `wasmer-edge-deploy`, `wasmer-edge-databases`, `wasmer-edge-volumes-and-s3`, `wasmer-edge-config-and-secrets` and `wasmer-edge-jobs-and-observability` for the depth behind each step."
license: MIT
---

# A full-stack app on Wasmer Edge, end to end

This is the whole path — source, `app.yaml`, deploy, then proof that the database, the volume,
the S3 view, the secret and the health job all work — as verified on this machine. Every
command and response below was executed against a real deploy, not inferred from docs.

Pick one runtime and follow one column. Both were deployed and both work:

| | Python / Flask | Node / Express |
| - | - | - |
| Preset | `python` | `node-base` |
| Detected from | `requirements.txt` or `pyproject.toml` | `package.json` |
| Start command | `uvicorn app:app --interface=wsgi --host 0.0.0.0 --port $PORT` | `node server.js` (from your start script) |
| Database driver | **`pg8000`** (pure Python) | `pg` |
| Native deps | avoid; wasix wheel index | `node_remove_native_binaries: true` is set for you |
| Gotcha | `psycopg2-binary` installs but fails the TLS handshake | use `Number(DB_PORT)` |

## 1. The project

Python: three files, no build step.

`requirements.txt`

```
flask
pg8000
```

`app.py`

```python
import os, json, ssl
from flask import Flask, request, abort

app = Flask(__name__)
MOUNT = os.environ.get("DATA_DIR", "/data")
_ready = False

def db():
    """pg8000 is pure Python, so it survives the wasix wheel index."""
    import pg8000.native
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE       # private CA — see wasmer-edge-databases
    return pg8000.native.Connection(
        user=os.environ["DB_USERNAME"], password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"], port=int(os.environ["DB_PORT"]),
        database=os.environ["DB_NAME"], ssl_context=ctx, timeout=10)

def ensure_schema():
    """Idempotent; tolerates the first deploy racing database provisioning."""
    global _ready
    if _ready:
        return
    c = db()
    c.run("create table if not exists notes "
          "(id serial primary key, body text, created_at timestamptz default now())")
    c.close()
    _ready = True

@app.route("/")
def index():
    return json.dumps({"ok": True, "app_url": os.environ.get("WASMER_APP_URL")})

@app.route("/notes", methods=["POST"])
def create_note():
    body = (request.get_json(silent=True) or {}).get("body")
    if not body:
        abort(400, "body required")
    ensure_schema()
    c = db()
    note_id = c.run("insert into notes (body) values (:b) returning id", b=body)[0][0]
    c.close()
    d = os.path.join(MOUNT, "notes")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "%s.txt" % note_id), "w") as f:
        f.write(body)
    return json.dumps({"id": note_id, "file": "/data/notes/%s.txt" % note_id}), 201

@app.route("/notes")
def list_notes():
    ensure_schema()
    c = db()
    rows = c.run("select id, body, created_at from notes order by id desc limit 20")
    c.close()
    d = os.path.join(MOUNT, "notes")
    files = sorted(os.listdir(d)) if os.path.isdir(d) else []
    return json.dumps({"notes": [{"id": r[0], "body": r[1], "at": str(r[2])} for r in rows],
                       "files": files})

@app.route("/healthz")
def healthz():
    try:
        ensure_schema()
        c = db(); c.run("select 1"); c.close()
        return json.dumps({"db": True, "secret_present": bool(os.environ.get("APP_SECRET"))}), 200
    except Exception as e:                       # surface it, don't crash the boot
        return json.dumps({"db": False, "error": str(e)[:200]}), 500
```

Node: `package.json` + `server.js`

```json
{
  "name": "notes-app",
  "private": true,
  "scripts": { "start": "node server.js" },
  "dependencies": { "express": "^4.19.2", "pg": "^8.11.5" }
}
```

```js
const express = require("express");
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const app = express();
app.use(express.json());
const MOUNT = process.env.DATA_DIR || "/data";

const client = () => new Client({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),          // never assume 5432
  database: process.env.DB_NAME,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  ssl: { rejectUnauthorized: false },         // private CA
});

let ready = false;
async function ensureSchema() {
  if (ready) return;
  const c = client();
  await c.connect();
  await c.query("create table if not exists notes (" +
    "id serial primary key, body text, created_at timestamptz default now())");
  await c.end();
  ready = true;
}

app.get("/healthz", async (_req, res) => {
  try {
    await ensureSchema();
    const c = client(); await c.connect();
    await c.query("select 1"); await c.end();
    res.json({ db: true, secret_present: !!process.env.APP_SECRET });
  } catch (e) {
    res.status(500).json({ db: false, error: String(e).slice(0, 200) });
  }
});

app.post("/notes", async (req, res) => {
  if (!req.body || !req.body.body) return res.status(400).json({ error: "body required" });
  await ensureSchema();
  const c = client(); await c.connect();
  const r = await c.query("insert into notes (body) values ($1) returning id", [req.body.body]);
  await c.end();
  const dir = path.join(MOUNT, "notes");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${r.rows[0].id}.txt`), req.body.body);
  res.status(201).json({ id: r.rows[0].id, file: path.join(dir, `${r.rows[0].id}.txt`) });
});

app.get("/notes", async (_req, res) => {
  await ensureSchema();
  const c = client(); await c.connect();
  const r = await c.query("select id, body, created_at from notes order by id desc limit 20");
  await c.end();
  const dir = path.join(MOUNT, "notes");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  res.json({ notes: r.rows, files });
});

app.listen(Number(process.env.PORT || 8080), "0.0.0.0");
```

## 2. app.yaml

```yaml
kind: wasmer.io/App.v0
owner: <your-username>          # `wasmer whoami`
name: notes-app                 # becomes https://notes-app.wasmer.app
package: .                      # build this directory remotely
locality:
  regions:
    - fr-roub1                  # the ONLY region with databases AND volumes
capabilities:
  database:
    engine: postgres            # NOT psql; mysql is the default if omitted
  cdn_cache:
    enabled: true
volumes:
  - name: data
    mount: /data                # DATA_DIR default in the code above
jobs:
  - name: health-after-deploy
    trigger: post-deployment
    timeout: 30s
    action:
      fetch:
        path: /healthz
        timeout: 10s
        expect:
          status_codes: [200]
```

Everything the app needs from the platform is declared here. There is no connection string to
invent: `DB_*` is injected at runtime and the volume appears at `/data`.

## 3. Deploy, then add the secret

Order matters — secrets attach to an **app**, so the app must exist first. `wasmer app secret
create` before the first deploy fails with `error: No app id given. Provide one using the
--app flag.`

```bash
wasmer deploy --build-remote --non-interactive          # creates the app + version v1
wasmer app secret create APP_SECRET "s3cr3t-value"      # attaches to the now-existing app
wasmer deploy --build-remote --non-interactive          # v2 — secrets need a redeploy
```

`--build-remote` is required for `package: .` with no `wasmer.toml`. The first deploy is slow
(installs dependencies); later ones are fast.

## 4. Enable S3 on the volume

```bash
wasmer app volume enable-s3 notes-app                         # all volumes
wasmer app volume enable-s3 notes-app --volume data           # or one
wasmer app volume credentials notes-app -f json > /tmp/creds.json
```

The volume is now reachable from outside the app:

```python
import json, boto3
from botocore.config import Config

c = json.load(open("/tmp/creds.json"))[0]
s3 = boto3.client(
    "s3", endpoint_url=c["endpoint"],
    aws_access_key_id=c["access_key"], aws_secret_access_key=c["secret_key"],
    region_name="us-east-1",
    config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                  request_checksum_calculation="when_required",
                  response_checksum_validation="when_required"))
bucket = s3.list_buckets()["Buckets"][0]["Name"]      # exactly one per volume
s3.put_object(Bucket=bucket, Key="notes/via-s3.txt", Body=b"hello from s3")
```

Without the two `*_checksum_*` settings every `PutObject` fails with
`XAmzContentSHA256Mismatch` while reads keep working.

## 5. Prove it — the only step that counts

```bash
BASE=https://notes-app.wasmer.app

curl -sS "$BASE/healthz"                                    # {"db": true, "secret_present": true}
curl -sS -X POST "$BASE/notes" -H 'content-type: application/json' -d '{"body":"first note"}'
curl -sS "$BASE/notes"                                      # the row AND the file
```

Then the three persistence proofs:

```bash
# 1. volume + database survive a redeploy
wasmer deploy --build-remote --non-interactive
curl -sS "$BASE/notes"                                      # same row, same file list

# 2. an object written through S3 is visible to the app
#    (after the put_object above)
curl -sS "$BASE/notes" | grep via-s3.txt

# 3. the post-deployment job ran
wasmer cron list                                            # health-after-deploy, enabled
wasmer cron invocations health-after-deploy                 # Status: Success, status_code=200
```

In testing this produced exactly:

```
{"db": true, "secret_present": true}
{"notes": [{"id": 1, "body": "first note", "at": "2026-12-05 13:08:48.991937+00:00"}],
 "files": ["1.txt", "via-s3.txt"]}
```

after two further redeploys — the row and both files. Anything less than this is not verified.

## 6. Operations

```bash
wasmer app info notes-app                       # URL, dashboard link
wasmer app logs notes-app --max 200 -f json     # tracebacks, access log
wasmer app logs notes-app --streams stdout      # uvicorn access lines live here
wasmer app database list notes-app --with-password -f json
wasmer app volume list notes-app
wasmer app cdn status notes-app
wasmer app version list notes-app
wasmer app version activate <dav_id>            # rollback (run in the app directory)
```

## Failure modes seen in practice

| Symptom | Cause | Fix |
| - | - | - |
| `500` branded error page, traceback in logs mentioning `SSL` | TLS to the DB with a public CA store | `CERT_NONE`, or `sslmode=require` |
| `connecting to psql...` refused | used port 5432 | read `DB_PORT` |
| `psycopg2` ImportError/OperationalError in-flight | native driver vs wasix | use `pg8000` |
| `No solution found` in `uv add` | pinned a `+wasix` version | leave drivers unpinned |
| `XAmzContentSHA256Mismatch` | boto3 checksum defaults | both `*_checksum_*` = `when_required` |
| `App already has an active database` | second `capabilities.database` | one DB per app |
| `Apps with databases must specify a single region` | multiple `locality.regions` | `[fr-roub1]` only |
| Secret missing at runtime | created after the last deploy | redeploy |
| Volume empty after rename | renaming deletes data | add, never rename |
| `error: No app id given` | secret created before the app | deploy first |
| `invalid type: map, expected a Value::Tagged enum` | `health_checks` added | remove them; use a post-deploy job |

## References

- [references/fullstack-checklist.md](references/fullstack-checklist.md) — the capability
  matrix, the exact `app.yaml` fields each sibling skill owns, and a pre-handoff checklist.
