# Research gate — the hard boundary

The gate is a real boundary: it is what stops a reconstruction becoming an improvised
lookalike. It evaluates the coverage matrix against the profile's evidence policy.

## Per profile

| Profile | Required evidence per cell |
| - | - |
| `static` | screenshot, measurement, responsive observation |
| `application` | screenshot, measurement, responsive observation, interaction trace |
| `production` | the same four |

A cell is complete only when it holds every required kind. Artifacts are typed by the prefix
of their recorded ID (`screenshot:<hash>`, `measurement:<hash>`, …); an untyped artifact does
not satisfy a requirement.

## Cell statuses

- `pending` — needs evidence. Blocks.
- `complete` — every required kind present.
- `unavailable` — evidence genuinely could not be obtained; needs a recorded reason.
- `waived` — deliberately not required for this cell; use sparingly and say why.
- `not_applicable` — the route is out of scope (`route --status excluded`).
- `stale` — invalidated by re-entry; needs re-observation.
- `contradictory` — observations disagree; needs reconciliation.

Blocking = `pending`, `stale`, `contradictory`, and `unavailable` (unless explicitly approved).

## Approve

```bash
python3 <skill>/scripts/rw.py matrix          # see counts and blockers
python3 <skill>/scripts/rw.py approve --summary "All routes evidenced at three viewports."
python3 <skill>/scripts/rw.py approve --degraded '<id>,<id>' \
  --rationale "The two /admin cells need a staff login we were not given."
```

A degraded approval must name **every** unavailable cell exactly — no more, no fewer — and
cannot be used to bypass pending, stale or contradictory cells. On success the command prints
the **baseline hash**; copy it into `coverage-report.md` and `fidelity-baseline.md`, mark them
`DONE`, and run `rw.py gate research_gate`.

The baseline hash covers the profile, routes, viewports and every cell's status and artifacts.
Any later research change makes the approval stale: the gate reports it, and you must re-approve
rather than editing the hash.

## Failure modes

- Writing "the research is complete and approved" in prose. The gate reads the recorded
  approval, not the sentence.
- Approving, then quietly adding a route so the hash no longer matches. Re-approve after any
  research change.
- Using `--degraded` for cells that are merely pending. The command refuses.
