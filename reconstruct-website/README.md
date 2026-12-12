# reconstruct-website

An agent skill that rebuilds a reference website as a working application through an
evidence-gated, resumable workflow. Research is not skippable: a route inventory, measured
design evidence and a coverage gate stand between the reference and the first line of
implementation.

## Use

```
/reconstruct-website https://example.com
/reconstruct-website https://example.com --profile production
/reconstruct-website https://example.com --audit-only
```

Install by placing this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/reconstruct-website/` or a project's `.claude/skills/reconstruct-website/`).

## What it does

A canonical 41-phase plan, filtered by profile (`static` 20 phases, `application` 21,
`production` 41) with a dynamic `page` phase that reports per route. Every phase leaves
documents and evidence under `artifacts/reconstruct-website/NN-*`, so a run resumes from disk
and can be audited afterwards. `scripts/rw.py` scaffolds the tree and enforces the order:

```bash
python3 scripts/rw.py init --url https://example.com --target . --profile application
python3 scripts/rw.py route / --purpose "Landing page"
python3 scripts/rw.py observe --route / --viewport desktop --kind screenshot --artifact shot.png
python3 scripts/rw.py approve --summary "Every route evidenced at three viewports."
python3 scripts/rw.py begin-implementation
python3 scripts/rw.py gate page
python3 scripts/rw.py verdict complete --summary "Typecheck, lint, tests and build passed."
```

The research gate is a coverage matrix of route × viewport × visual state × interaction. Each
cell needs typed evidence (screenshot, measurement, responsive observation, and — above
`static` — an interaction trace) or an explicit unavailable/waived status with a reason.
Degraded approval must name every unavailable cell exactly; pending cells cannot be waived
away. The approved baseline is hashed, so any later research change makes it visibly stale.
Implementation stays locked until the gate passes, and the guard fails every research gate if
application files changed.

Rejection sends work backwards with `rw.py reopen PHASE --reason TEXT`, invalidating that phase
and everything after it and staling the evidence they produced, within a bounded re-entry
budget.

## Contents

| Path | Purpose |
| - | - |
| `SKILL.md` | Agent-facing workflow, rules, phases, commands |
| `references/` | Depth, loaded per stage: init, recon, visual research, interactions, assets, responsive, architecture, design system, gate, bootstrap, shell, components, page, data, validation, accessibility, performance, production, final validation |
| `templates/` | Seeds for the key artefacts (initial state, route inventory, visual measurements, gate report, page log, final report) |
| `scripts/rw.py` | Phase engine: scaffolding, coverage matrix, gate approval, re-entry, guard, evidence check |
| `scripts/validate_skill.py` | Validates this skill's own structure |
| `tests/` | Proof the gates, matrix, re-entry and guard can fail |

## Limitations

- It cannot drive a browser itself; the agent needs Playwright, DevTools or a browser tool for
  observation and screenshots. Where it is unavailable, cells are recorded unavailable and
  approved degraded — the report must say what was not verified.
- Gates check structure, traceability and evidence hashes, not design quality or that a
  screenshot is what it claims to be; looking at the rendered result remains the agent's job.
- The guard covers files visible to `git ls-files -co --exclude-standard` (or a directory walk
  outside git). Ignored build output is not guarded.
- The target stack follows the user's constraints; the default assumption is a modern React app.

## Validate

```bash
python3 reconstruct-website/scripts/validate_skill.py
python3 -m pytest reconstruct-website/tests -q
```
