# wasmer — Agent Skills for deploying full-stack apps to Wasmer Edge

Six independent, cross-referenced skills that teach an agent to take a full-stack application
(web server, SQL database, persistent file/object storage, secrets, scheduled jobs) and run it
on [Wasmer Edge](https://wasmer.io) using the `wasmer` CLI.

They are written for an agent that already has a **`wasmer` CLI that is installed and
authenticated** on the machine. Nothing here provisions credentials; step one of anything is
`wasmer whoami`.

## The set

| Skill | Use it for |
| - | - |
| [`wasmer-edge-deploy`](wasmer-edge-deploy/SKILL.md) | `app.yaml`, remote autobuild presets (static / Python / Node / Next.js), hand-written `wasmer.toml`, deploy flags, the `wasmer app` lifecycle commands |
| [`wasmer-edge-databases`](wasmer-edge-databases/SKILL.md) | The one managed Postgres/MySQL per app: `DB_*` variables, `fr-roub1`, private-CA TLS, which driver actually works |
| [`wasmer-edge-volumes-and-s3`](wasmer-edge-volumes-and-s3/SKILL.md) | Persistent disk at a mount path, exposing it as an S3 bucket, boto3/rclone recipes, the data-loss traps |
| [`wasmer-edge-config-and-secrets`](wasmer-edge-config-and-secrets/SKILL.md) | `env:` vs secrets vs `--env-file`, the `wasmer app secret` family, propagation via redeploy |
| [`wasmer-edge-jobs-and-observability`](wasmer-edge-jobs-and-observability/SKILL.md) | Cron/interval/deployment jobs, health checks (and why to avoid them), logs, CDN cache, versions and rollback |
| [`wasmer-edge-fullstack`](wasmer-edge-fullstack/SKILL.md) | The whole thing end to end — Flask+pg8000 or Express+pg, database + volume + S3 + secret + post-deploy job, with the proof checklist |

Each skill's `description` names the sibling it defers to, so an agent that loads one is pointed
at the right next one instead of guessing.

## What makes these different from the docs

Everything asserted here was executed against real deploys on a real account, and where the
platform behaved worse than its documentation claims, the skill says so:

- The Python autobuild installs from a **wasix** wheel index: `psycopg2-binary` imports but its
  TLS handshake fails against the managed database; **`pg8000` works**. Pinning a `+wasix`
  driver version breaks the build's later `uv add` step.
- Managed databases and volumes exist in **exactly one region**, `fr-roub1`; the injected
  variables are `DB_HOST/DB_PORT/DB_NAME/DB_USERNAME/DB_PASSWORD` with **no** `DATABASE_URL`
  and non-standard ports.
- The volume S3 endpoint rejects boto3's default checksums — `XAmzContentSHA256Mismatch` on
  every `PutObject` while reads keep working, unless both `*_checksum_*` settings are
  `when_required`.
- `health_checks` needs a `!http` YAML tag, deploys and serves traffic fine, and then makes
  every subsequent config read fail to deserialize. The skills tell you not to use them and
  give the `post-deployment` fetch job that covers the same need.
- Scheduled cron jobs are **plan-gated**: the job is created and listed as enabled but never
  fires, and only `wasmer cron invocations` reveals it. Deployment-triggered jobs do run.
- `wasmer deploy` rewrites your local `app.yaml` (adding `app_id` and an `annotations:` block).
  Local schema validation is lax; the backend is not.

## Install

Copy or symlink the individual skill directories into wherever your agent loads skills from —
for Claude Code, `~/.claude/skills/<skill>/` or a project's `.claude/skills/<skill>/`. Each
directory is self-contained (`SKILL.md` + `references/`); the sibling cross-references are by
name, not by path, so they keep working wherever they land.

```bash
for s in wasmer-edge-*; do ln -sfn "$PWD/$s" ~/.claude/skills/"$s"; done
```

## Validating this skill set

The set ships its own structural validator and proof that the validator can fail:

```bash
python3 wasmer/tests/validate_skills.py wasmer     # 6 skills validated
python3 -m unittest discover -s wasmer/tests -v    # 15 tests, all pass
```

`validate_skills.py` enforces the invariants this repository applies to every skill: a
`name` matching the directory, a `description` that states *when* (and fits the platform
limit), `license: MIT`, every linked reference existing and non-empty, no orphaned reference
file, no cross-reference to a skill that does not exist, and no leaked authoring environment
(absolute home paths, account/namespace names, live tenant hostnames, S3 keys, passwords,
app/version ids). The unittest suite builds deliberately broken trees and asserts each one is
rejected, so a green validator means something.

## Limitations worth knowing before you start

- Auth, billing, plan limits and the dashboard-only actions (database credential rotation,
  database deletion, restoring backups) are **not** covered — they are not reachable from the
  CLI the way these skills need.
- `wasmer app region list` hangs on the machine these were verified on; the region table in
  `wasmer-edge-deploy/references/app-yaml-reference.md` is the substitute.
- Only the `static-website` registry template actually exists; the Python/Next.js/Astro starter
  templates named in older docs return "not found in the registry".
- Cron timing is documented but not promised: verify with `wasmer cron invocations`.

## Conventions

`SKILL.md` is agent-facing (when to use it, what to do, what bites); `references/` is the depth
loaded on demand. The skills follow this repository's rules in
[`../AGENTS.md`](../AGENTS.md): a `name` that matches its directory, a `description` that states
*when*, and no claim that something works unless it was verified.
