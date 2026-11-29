# The mobile gate

`bun run check:mobile [base-url]` (`website/scripts/check-mobile.mjs`) is a Playwright script that
fails the build when the site is not usable on a phone. It is wired into
`.github/workflows/website.yml` and the validator checks that it is.

## What it asserts

At 320, 375 and 414 px wide, with touch and mobile emulation:

1. `<meta name="viewport">` exists, and the layout does not lock zoom.
2. No horizontal overflow on the home page, the docs overview, or **every** doc page of the latest
   version: `documentElement.scrollWidth <= clientWidth`, and no element extends past the right edge
   unless an ancestor scrolls or clips it.
3. The header hamburger is visible and opens the navigation drawer; on a docs page, "Browse
   documentation" opens the docs drawer.
4. Every preset in the MCP playground, sent with "Send request", leaves the page inside the viewport.
5. Every doc page shows a version tag and a "Copy page" control.

It needs a *running* site that serves `/api/docs` (the production server or `bun run dev`); it uses
that endpoint to discover pages. It is proven to fail: pointed at a page with a 2000 px element and no
viewport meta it exits 1 with one line per violation.

## Why these checks exist

Each one is a bug that shipped once:

| Symptom | Cause | Fix in the template |
| - | - | - |
| No way to navigate on a phone | Header links `hidden md:flex`, sidebar `hidden lg:block`, nothing else | `MobileNav` (hamburger) and `MobileDocsNav` (drawer) |
| Home page scrolls sideways | CSS grid column sized to its widest child (`min-content`) | `[&>*]:min-w-0` on grids; `grid-cols-[minmax(0,1fr)]` |
| Page jumps to ~3500 px wide after "Send request" | A `<pre>` with long JSON inside a grid child without `min-w-0`; the column grew to fit it | `min-w-0` on every grid child and card; response box is `overflow-auto max-w-full` |
| One long inline `code` forces the page wider | Unbreakable string in a paragraph | `p code, li code, td code { overflow-wrap: anywhere }` |
| Tables and code blocks clip | Wide content with no scroll container | tables in `overflow-x-auto`, `pre` scrolls |

`globals.css` also sets `html, body { overflow-x: clip }` as a **safety net**. It hides stray overflow
but does not fix it — and the gate measures `scrollWidth` *and* element rects so a clipped bug is still
reported. Do not remove either.

## When you add UI

Any new grid, flex row or card that holds user-sized content (code, JSON, tables, long names) needs
`min-w-0`, and any block that can be wider than a phone needs its own `overflow-x-auto`. Add the new
page or interaction to `check-mobile.mjs`; the gate only protects what it visits.

## Running it

```bash
cd website
npx playwright install chromium          # once
bun run build && (cd .next/standalone && PORT=3000 node server.js &)
bun run check:mobile http://localhost:3000
```

A **dev server can serve stale CSS** after a stylesheet edit (the new rule is missing from the served
chunk). Verify layout fixes against a production build, not `next dev`.

Static hosts (no `/api/docs`) cannot be gated directly; gate the production server build of the same
sources, then deploy the export.
