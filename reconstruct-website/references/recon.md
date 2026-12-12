# Recon — inventory the site before anything else

Discovery only. Do not write application code. Inspect the homepage and every discoverable
route: navigation, footer, menus, dropdowns, modals, forms, search, filters, tabs, cards,
tables, pagination, loading/error/empty states, auth UI, responsive behaviour, interactive
elements. Record the information architecture, not just a list of URLs.

## What a route row needs

For each surface: purpose, layout, major components, interactions, data requirements, states,
and how it was discovered (navigation, footer, sitemap, `robots.txt`, crawled link). Pages
behind auth or a paywall are `unavailable`; pages deliberately out of scope are `excluded` —
both need a reason of at least ten characters.

## Register the matrix

`rw.py` builds the coverage matrix from the registered routes: one cell per

```
route | viewport | visual state | interaction cluster
```

The states and interaction clusters you register determine how many cells must be evidenced
later. Register the states you actually saw (`loaded`, `empty`, `error`, `loading`, `modal`,
`) and the clusters that matter (`page`, `menu`, `search`, `form`), not a generic "page" for
everything.

```bash
python3 <skill>/scripts/rw.py route / --purpose "Marketing landing"
python3 <skill>/scripts/rw.py route /pricing --states loaded,error
python3 <skill>/scripts/rw.py route /docs --interactions page,search
python3 <skill>/scripts/rw.py route /admin --status unavailable --reason "Requires a staff login"
python3 <skill>/scripts/rw.py matrix
```

`rw.py matrix` is the fastest way to see how much work the site really is: routes × viewports ×
states × clusters. Use it to agree scope in `init` terms rather than discovering it at the gate.

## Output

`02-recon/route-inventory.md`, `viewport-matrix.md`, `visual-states.md`, each `DONE` and
naming every registered route. Then `rw.py gate recon`, which also requires every configured
viewport to be mentioned.

## Failure modes

- Registering only `/` because it is the easiest. The gate checks that every registered route
  appears in the inventory, not that you found them all — completeness is your job.
- Registering states you never looked at. They become cells you cannot evidence, which blocks
  the gate until you either observe them or mark them unavailable.
