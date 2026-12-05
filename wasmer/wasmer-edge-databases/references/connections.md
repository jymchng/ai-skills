# Database connection snippets

All assume the five injected variables `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`,
`DB_PASSWORD`. Copy these rather than improvising — each one encodes the TLS rule and the
non-standard port.

## DSN builder (shell)

```bash
wasmer app database list <app> --with-password -f json > creds.json
DSN=$(python3 -c "import json;d=json.load(open('creds.json'))[0];print(f\"postgresql://{d['username']}:{d['password']}@{d['host']}:{d['port']}/{d['name']}?sslmode=require\")")
psql "$DSN" -c '\dt'
```

MySQL variant:

```bash
mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USERNAME" -p"$DB_PASSWORD" "$DB_NAME"
```

## Python — pg8000 (recommended)

`requirements.txt`:
```
flask
pg8000
```

```python
import os, ssl, pg8000.native

def connect():
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return pg8000.native.Connection(
        user=os.environ["DB_USERNAME"],
        password=os.environ["DB_PASSWORD"],
        host=os.environ["DB_HOST"],
        port=int(os.environ["DB_PORT"]),
        database=os.environ["DB_NAME"],
        ssl_context=ctx,
        timeout=10,
    )

# run() returns rows; parameters use :name style
rows = connect().run("select :a::int + :b::int", a=1, b=2)
```

## Python — psycopg2 (accepts the connection, verify TLS yourself)

```python
import os, psycopg2
conn = psycopg2.connect(
    host=os.environ["DB_HOST"], port=os.environ["DB_PORT"],
    dbname=os.environ["DB_NAME"], user=os.environ["DB_USERNAME"],
    password=os.environ["DB_PASSWORD"], sslmode="require", connect_timeout=10,
)
```

If the TLS handshake fails inside the wasix build, switch to pg8000 rather than fighting it.

## Node — pg

`package.json`: `"pg": "^8.11.5"` (leave it loose; do not pin)

```js
import pg from "pg";
export const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  ssl: { rejectUnauthorized: false }, // private CA
});
```

## Node — mysql2

```js
import mysql from "mysql2/promise";
export const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
});
```

## Django

```python
import os
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ["DB_NAME"],
        "USER": os.environ["DB_USERNAME"],
        "PASSWORD": os.environ["DB_PASSWORD"],
        "HOST": os.environ["DB_HOST"],
        "PORT": os.environ["DB_PORT"],
        "OPTIONS": {"sslmode": "require"},
    }
}
```

For MySQL use `django.db.backends.mysql` and drop `sslmode`.

## Prisma / Drizzle (Node)

Neither can read the five variables directly; set the URL at runtime:

```js
process.env.DATABASE_URL =
  `postgresql://${process.env.DB_USERNAME}:${process.env.DB_PASSWORD}` +
  `@${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}?sslmode=require`;
```

For Prisma, `sslmode=require` (not `verify-full`) matches the private CA. Run migrations as a
`pre-deployment` job or from your machine with the DSN above — not from local dev defaults.

## Common failure → cause

| Error | Cause |
| - | - |
| `Connection refused` / timeout | Used 5432/3306 instead of `DB_PORT`, or hardcoded a host |
| `self-signed certificate in certificate chain` | Chain verification left on |
| `password authentication failed` | Credentials rotated, or stale after a delete/recreate |
| `Changing the engine of an existing database is not supported` | Tried mysql↔postgres |
| `App already has an active database` | Second `capabilities.database` create |
