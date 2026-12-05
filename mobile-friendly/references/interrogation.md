# Interrogation (Phases 0-2)

Goal: know the application as a user and as a maintainer before proposing anything. Source
code tells you what was intended; only the running app tells you what happens.

## Phase 0 — reconnaissance checklist

Read first: README, AGENTS.md, CLAUDE.md, CONTRIBUTING.md, existing PRDs, design and
architecture docs, earlier UI/UX audits. Their rules bind you.

| Inspect | Where to look | Record |
| - | - | - |
| Framework + version, entry points | `package.json`, `pyproject.toml`, `composer.json`, config files | `repository-inventory.md` |
| Routing, layouts, pages | `app/`, `pages/`, `routes/`, router config | route list |
| CSS architecture | Tailwind config, CSS modules, SCSS, CSS-in-JS, global CSS | `existing-design-system.md` |
| Tokens, type, colour, icons, theme/dark mode | token files, theme provider, font loading | same |
| Existing breakpoints and mobile code | `grep -rE "@media|@container|useMediaQuery|matchMedia|md:|lg:|isMobile"` | `existing-responsive-implementation.md` |
| Overlay + navigation infrastructure | dialog, drawer, popover, menu components | same |
| Forms, state, data fetching, auth | form libs, stores, API layer, guards | `application-overview.md` |
| Tests, CI, build | test config, workflows, scripts | `baseline-test-results.md` |

Baseline before any edit: install, run the dev server, run unit/e2e tests, lint, types and the
production build. Record every pre-existing failure verbatim so it is never blamed on you.
Capture desktop **and** mobile baseline screenshots of the main screens.

`mf.py init` snapshots the working tree here; later changes to application files are flagged.

## Phase 1 — drive the real application

Use a real browser (Playwright, Puppeteer, DevTools MCP/browser tool). Emulate touch and device
metrics: `hasTouch`, `isMobile`, device scale factor 2-3, a mobile user agent only if the app
sniffs it (note that as a finding).

Viewport sweep (portrait; landscape where relevant): 320x568, 375x812, 430x932, 768x1024,
1024x768, 1280x800, 1440x900, 1920x1080. Not every interaction at every size, but every major
screen is assessed in each relevant device class.

Coverage, in this order:

1. **Enumerate** routes (router config + sitemap + navigation + links in the DOM).
2. **Visit** each route; open each tab, dropdown, modal, drawer, context menu, form, settings
   screen and complex widget.
3. **Run the journeys**: sign-in/up, navigate sections, create/edit/delete, search/filter,
   upload, open actions, view details, multi-step flows, trigger validation errors, recover from
   failures.
4. **State matrix** for each data screen: empty, loading, error, long content, short content, many
   items, RTL or long-word strings if the product is localised.
5. **Interactions** on a touch profile: tap, scroll (vertical, horizontal, nested), expand and
   collapse, drag-and-drop, focus an input with the keyboard open (emulate via visual viewport or
   a real device), back navigation, toast dismissal, sticky elements.
6. **Components**: for each class in the component inventory note desktop behaviour, mobile
   behaviour, whether the interaction model must change.

For authenticated apps use only supplied test accounts or an existing session. Do not bypass
auth, guess credentials, or create accounts on production. Unreachable screens go in the
inventory as "not accessed: reason".

### The twenty questions (ask of every major screen)

Discoverability of features; navigation without a sidebar; one-hand reach; visible primary
actions; secondary actions without clutter; hierarchy; readability; form comfort; overlay
behaviour; unnecessary horizontal scroll; workflow completion; keyboard-open usability; touch
target size; sticky obstruction; nested scroll traps; hover dependence; hidden-feature
inaccessibility; orientation and context in navigation; feedback; error recovery.

### Automated probes (starting points, then look)

```js
// horizontal overflow: elements wider than the viewport
[...document.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > innerWidth + 1)
// small touch targets
[...document.querySelectorAll('a,button,input,select,textarea,[role=button],[tabindex]')]
  .filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.width < 24 || r.height < 24); })
// hover-only rules in loaded CSS: grep stylesheets for :hover that reveal display/visibility/opacity
```

Counts are leads, not findings; confirm visually and by interaction.

## Phase 2 — findings

One block per issue in `02-findings/findings.md` (format in `templates/findings.md`). Fields:
ID `MF-NNN`, title, route, component, viewport, category, severity, current and expected
behaviour, evidence, user impact, reproducibility, confidence.

Severity: **P0** core workflow inaccessible or broken; **P1** important feature significantly
degraded; **P2** works but needs unnecessary effort; **P3** minor. Confidence reflects how
directly you observed it; a source-only suspicion is Low until reproduced.

Merge duplicates (same root cause, many screens: one finding, list the routes). Reproduction
steps go in `reproduction-steps.md`; screenshots in `02-findings/screenshots/` with names like
`MF-001-dashboard-375x812.png`; `evidence-index.md` maps ID -> evidence.

Do not manufacture findings. An empty or short findings file on an already good app is a valid
result; write `No findings:` plus the evidence behind it.
