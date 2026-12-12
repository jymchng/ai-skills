# Interaction analysis — behaviour, not appearance

A reconstruction that renders but does not behave is a screenshot. Record what each control
actually does: hover/focus/active states, dropdowns, navigation transitions, modals, drawers,
accordions, tabs, carousels, form validation, loading states, requests, infinite scrolling,
pagination, URL and query state, animations and keyboard interaction.

## Traces

Write numbered traces with the observable outcome, not only the terminal state:

1. **Open `/`, click "Filters".**
   - Precondition: page loaded, no filter applied.
   - Actions: click, wait for network idle.
   - Visible outcome: drawer slides in; results grid dims.
   - Navigation effect: `?filters=1` appended.
   - Network effect: `GET /api/facets`.
   - Focus effect: focus moves to the drawer; `Escape` closes and returns focus.

That structure is what makes an interaction testable in `interaction_validation` later.

## Profile matters

`static` does not require interaction-trace evidence; `application` and `production` do. In
those profiles, every cell needs an `interaction_trace` artifact:

```bash
python3 <skill>/scripts/rw.py observe --route / --viewport desktop \
  --kind interaction_trace --artifact artifacts/reconstruct-website/04-interaction-analysis/traces/filters.json \
  --phase interaction_analysis
```

## Output

`04-interaction-analysis/interaction-inventory.md`, `interaction-traces.md`. Then
`rw.py gate interaction_analysis`, which requires every registered route in the inventory.

## Failure modes

- Documenting only happy-path clicks. States such as validation errors, empty results and
  network failure are part of the behaviour and part of the matrix.
- Assuming a control is keyboard-operable because it looks like a button. Test it.
