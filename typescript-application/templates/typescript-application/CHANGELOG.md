# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The Release workflow requires a
`## [x.y.z]` heading for the version it publishes.

## [Unreleased]

## [0.1.0] - 2026-11-29

### Added

- Fastify 5 HTTP API with Zod request and response validation and an OpenAPI 3.1 document.
- `projects` example module: create, read, update, delete and cursor-paginated list.
- PostgreSQL persistence with Drizzle ORM, committed SQL migrations and database-level
  constraints.
- Typed environment validation, a structured error envelope, request ids, pino logging with
  redaction, health and readiness endpoints, and graceful shutdown.
- Unit and integration test suites with an 81% coverage threshold.
- Multi-stage, non-root Docker image; Docker Compose for local PostgreSQL.
- GitHub Actions for CI, security scanning and releases; Dependabot configuration.
- `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` and Copilot instructions for AI coding agents.
