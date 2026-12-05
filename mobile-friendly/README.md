# mobile-friendly

An agent skill that turns an existing web application into a genuinely good mobile experience
by interrogating the real app first, saving evidence to disk, and only then designing,
implementing and re-verifying. Framework-agnostic; adapts to the repository's own stack.

## Use

```
/mobile-friendly                    # whole application
/mobile-friendly /projects          # a route, section or workflow
/mobile-friendly --audit-only       # Phases 0-7: findings, research, plan; no code changes
```

Install by placing this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/mobile-friendly/` or a project's `.claude/skills/mobile-friendly/`).

## What it does

Twelve ordered phases (0 reconnaissance -> 11 final report), each with mandatory outputs under
`artifacts/mobile-friendly/NN-*/` in the target repository, so a run can be resumed from disk.
`scripts/mf.py` scaffolds the tree and enforces the order:

```bash
python3 scripts/mf.py init --scope "entire application"   # or --audit-only
python3 scripts/mf.py status                               # resume point
python3 scripts/mf.py gate 2                               # validates findings and records the gate
python3 scripts/mf.py begin-implementation                 # only after gates 0-7
python3 scripts/mf.py verdict --results layout-results.md \
    --checks 248 --viewports 9 --script scripts/mf-layout-audit.mjs --write
```

Gates check more than file presence: findings must carry the required fields and evidence,
gaps and enhancements must cite real finding IDs, every P0/P1 finding needs an enhancement or an
explicit deferral, every enhancement needs acceptance criteria and a task, screenshots must
exist (or a documented limitation), viewports must be covered, every P0/P1 and every enumerated
surface must be revisited after implementation, and each testing results file must quote a
`VERDICT: PASS <n>/<n> checks` line naming the script that produced it, so a prose claim cannot
stand in for a run. Before implementation (and always in audit-only mode) application files are
snapshotted; any change blocks the gates.

Why that last rule exists: a run can satisfy every artefact gate and still ship a layout its own
user calls ugly. Phase 1 therefore also enumerates **surfaces** — tab panels, code-split panels,
drawers, dialogs — because code-split UI is not in the DOM until it is opened, so a per-route
scan silently skips it. [references/verification-harness.md](references/verification-harness.md)
collects the twelve measurement traps that produced exactly that outcome, each with the number
that caught it.

## Contents

| Path | Purpose |
| - | - |
| `SKILL.md` | Agent-facing workflow, rules, gates |
| `references/` | Depth, loaded per phase: interrogation, orchestration, component research, layouts, navigation, component adaptation, touch, accessibility, testing, verification harness, quality checklist |
| `templates/` | Seeds for the stub artefacts (findings, registers, decision matrix, report, per-screen audit) |
| `scripts/mf.py` | Scaffolder, gate checker, change guard |
| `scripts/validate_skill.py` | Validates this skill's own structure |
| `tests/` | Proof the gates can fail |

## Limitations

- It cannot drive a browser itself; the agent needs Playwright, DevTools or a browser tool. If
  there is none, gates require documented limitations and the report must say what was not verified.
- Emulated viewports approximate real devices, especially the virtual keyboard and safe areas.
- Gates check structure, traceability and the presence of a measured verdict, not design
  quality. Geometry is computable; taste is not — the adversarial review and the visual
  judgement remain the agent's or the user's job.
- The agent may be unable to view images at all. The harness is then the only evidence; the
  skill requires that this is stated rather than papered over with a visual claim.
- The snapshot guard covers files visible to `git ls-files -co --exclude-standard` (or a directory
  walk outside git). Ignored build output is not guarded.

## Validate

```bash
python3 mobile-friendly/scripts/validate_skill.py
python3 -m pytest mobile-friendly/tests -q
```
