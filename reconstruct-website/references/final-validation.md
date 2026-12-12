# Final validation — the closing evidence gate

This is not a recap of intended work. Run the checks against the current tree and record the
result of each.

## Run

- Type checking, linting, the project's tests, and a production build — exact commands and
  pass/fail.
- Every registered route: it loads, it renders without console errors, its assets resolve.
- Responsive behaviour at each configured viewport.
- Visual and interaction comparison against the reference.
- Accessibility checks and performance measurements.
- The project's own conventions (framework conventions, lint rules, styling approach).

Since rework may have invalidated earlier approvals, re-check rather than assuming a previous
phase's approval still holds. Identify the revision you validated.

## Verdict

```bash
python3 <skill>/scripts/rw.py verdict complete \
  --summary "Typecheck, lint, 42 tests, production build and a 3-viewport visual comparison passed."
python3 <skill>/scripts/rw.py verdict blocked \
  --issue "The checkout flow fails at payment step; the reference uses a hosted widget we cannot reproduce."
```

A `complete` verdict needs a real summary; a `blocked` verdict needs a concrete issue. Then
finish `41-final-validation/final-validation.md` and `final-report.md` and run
`rw.py gate final_validation`. The gate records the outcome as `complete` or `blocked`.

Never report success when a critical check failed. A blocked run is a legitimate terminal
outcome with a documented reason — a false "complete" is not.

## Report

`final-report.md` must state what was built, the checks with results and evidence, where
fidelity deviates and why, and what remains. Claim only what you verified; list unverified areas
explicitly.
