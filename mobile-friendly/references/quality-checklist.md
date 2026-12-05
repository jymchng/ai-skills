# Quality checklist (Phases 10-11)

Tick only what you verified. Unverified = write it under Remaining work.

## Mobile quality

- [ ] All primary routes reachable at 375px; every nav item works by touch and keyboard
- [ ] Every previously reachable desktop feature still has a mobile path (parity table in the report)
- [ ] No essential action requires hover or a gesture alone
- [ ] Primary touch targets ~44x44, spacing >= 8px, icon-only controls have accessible names
- [ ] No unintended horizontal overflow at 320/375/430/768
- [ ] Forms: right input types, labels, errors adjacent, keyboard never hides focus or submit
- [ ] Overlays fit `dvh`, respect safe areas, dismiss with button/Esc/back, trap and return focus
- [ ] Tables/data keep essential information; scroll affordance visible if scrolling
- [ ] Sticky chrome within budget; no obscured content or anchors
- [ ] Orientation change keeps state and layout sane; zoom not disabled
- [ ] Reduced motion honoured; no heavy animations

## Preservation

- [ ] Brand, tokens, type and tone unchanged unless a finding justified the change
- [ ] Routes/URLs, API contracts, state, persistence, auth and permissions unchanged
- [ ] Desktop screens checked at 1280/1440/1920, no regressions
- [ ] Project's unit/integration/e2e/lint/types/build >= baseline
- [ ] No unnecessary dependencies; each new one has a decision-matrix row and source

## Traceability

- [ ] Every ENH cites an MF; every P0/P1 has an ENH or an explicit deferral
- [ ] Every ENH has acceptance criteria and a task; every task is Done or Deferred with reason
- [ ] Every acceptance criterion has a result in `09-testing/`
- [ ] Final report headings complete; counts match the registers
- [ ] Screenshots were inspected, not just generated — or the inability to view them is stated
- [ ] Accessibility statements list exactly what was run
- [ ] Every surface in `surface-inventory.md` was opened, scanned inside, and re-tested after
      implementation (gates 1, 9, 10)
- [ ] Each testing results file quotes a `VERDICT:` line with a check count and the script name
- [ ] The harness lives in the repository and exits non-zero on failure, so the verdict can be
      reproduced by a reviewer
- [ ] Each claim is labelled measurement or visual judgement; no "looks right" without a look

## Honesty

- [ ] Limitations named: unreachable screens, untested browsers/devices, missing tools, any
      harness that could not run (`VERDICT: NOT RUN` in `09-testing/limitations.md`)
- [ ] Defects introduced by your own fixes were caught and corrected — not shipped because the
      first audit passed
- [ ] Audit-only run: no application file changed (`mf.py guard`), no "mobile-friendly" claim
