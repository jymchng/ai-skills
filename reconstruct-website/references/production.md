# Production phases — infrastructure and verification pairs

Only the `production` profile runs these. Each implementation phase has a paired verifier that
must pass before the next pair starts; a rejection in a verifier retries that phase, it does not
skip ahead.

| Pair | Implement | Verify |
| - | - | - |
| Database | `sqlite_db` — schema, deterministic seed, reset/reseed | `verify_sqlite` — seed reproducibility, app consumption, no hard-coded records |
| ORM | `prisma` — schema, migrations, client, seed | `verify_prisma` — fresh and existing migrations, generation, relations, types |
| Client data | `tanstack_query` — QueryClient, keys, mutations, invalidation | `verify_tanstack` — states, client/server boundaries, server-only code excluded from the bundle |
| Environment | `env_config` — `.env.local`, `.env.example`, `.env.prod`, documented variables | `verify_env` — every variable documented, no secrets, names match code |
| Containers | `docker` — multi-stage Dockerfile, compose, ignore files, docs | `verify_docker` — syntax, build, startup, health, no baked secrets |
| Hosting | `netlify` — build command, publish dir, redirects, headers | `verify_netlify` — config validity, build compatibility, documented limitations |
| Proxy | `caddy` — reverse proxy, HTTPS, headers, compression | `verify_caddy` — syntax, upstream, ports, WebSocket, docs |
| Commands | `package_commands` — dev, quality, database, docker, deploy scripts | `verify_package` — each command exists and runs |
| Automation | `scripts` — env, database, dev, quality, docker, deploy, diagnostics | `verify_scripts` — `bash -n`, permissions, missing prerequisites, destructive safeguards |
| Docs | `docs` — overview, architecture, operations, troubleshooting | `verify_docs` — docs match reality; no outdated commands or paths |

Each phase writes its document under its numbered directory and passes its own gate:

```bash
python3 <skill>/scripts/rw.py gate sqlite_db
python3 <skill>/scripts/rw.py gate verify_sqlite
```

## Rules

- No real secrets in any environment file or image; documentation says how to generate them.
- Verification means running the thing. "Configured" is not "verified".
- Document limitations honestly (for example, an ephemeral SQLite file on a serverless host).
