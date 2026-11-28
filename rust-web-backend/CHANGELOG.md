# Changelog

Every version of this skill that a project could have been scaffolded from, and every
change that would alter a rendered project, is recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the skill uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Two rules make the file useful rather than decorative:

- A change that alters a rendered file is a **breaking** change for anyone re-scaffolding
  or diffing against the template, even when it looks cosmetic in this repository.
- Every entry names the file it touched. A reader deciding whether to re-render needs to
  know what moved, not just that something moved.

## [Unreleased]

### Added

- `template/` — a complete Axum + Tokio + SQLx + PostgreSQL backend starting point:
  application bootstrap, typed configuration, request-scoped observability, RFC 9457
  error responses, Argon2id + JWT authentication with an RBAC guard, a `users` CRUD
  module using runtime SQLx queries, SQL migrations, an integration-test harness that
  skips cleanly without `DATABASE_URL`, a multi-stage Dockerfile, a Compose service for
  PostgreSQL and three GitHub Actions workflows.
- `references/` — architecture, HTTP API, database, security, observability, testing,
  deployment and tooling notes behind the template's choices.
- `scripts/install-toolchain.sh` and `scripts/scaffold.py`.
- `SKILL.md`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `llms.txt`, `llms-full.txt` and
  `skills/README.md` at the package root.

### Notes

- The template is shipped as source. No `cargo` command, container build or migration
  run was performed against it before release, and no file claims otherwise. Treat the
  first `cargo fmt`/`clippy`/`test` run in a rendered project as the real first run.

[Unreleased]: https://github.com/jymchng/ai-skills/compare/rust-web-backend-v0.1.0...HEAD
