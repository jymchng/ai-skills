# Page — one route at a time

`page` is a repeated phase: `rw.py` requires a section per registered route in
`13-page/pages.md`. Implement each route against its own reference evidence before moving on.

## Per route

- Re-open the reference page at the configured viewports and its state screenshots.
- Implement layout, content, responsive behaviour, interactions, data fetching, loading and
  error states.
- Compare the result to the reference screenshots; fix the discrepancies you can see.
- Record the section, then move to the next route.

A page is not complete because it renders. It is complete when you have compared it and either
matched it or recorded an accepted deviation.

## Section format

```markdown
## /pricing

- **Status:** implemented
- Evidence used: 03-visual-research/screenshots/pricing-desktop.png, …
- Components: PricingCard, BillingToggle
- Responsive: cards stack at < 768px; toggle becomes a segmented control
- Data and states: monthly/annual from mock; loading skeleton; error banner
- Discrepancies fixed: card padding 24 → 28px
```

The gate needs `**Status:** implemented` and every registered route present.

## Failure modes

- Implementing the routes in a different order to the inventory and losing one.
- Marking a route implemented with a TODO layout and no comparison.
