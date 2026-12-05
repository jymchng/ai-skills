# Testing strategy (Phases 0, 9, 10)

Passing tests and a screenshot that fits is not proof the app works on a phone. Verify behaviour,
then look.

## Viewports

Interrogation: 320x568, 375x812, 430x932, 768x1024, 1024x768, 1280x800, 1440x900, 1920x1080.
Final testing adds 390x844. Portrait and landscape where relevant; also 200% browser zoom on a
representative screen. Use the project's existing Playwright/Cypress setup if there is one;
otherwise a throwaway script in the artefact directory, not new project dependencies.

```ts
// Playwright sketch: touch emulation + overflow probe
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true,
  isMobile: true, deviceScaleFactor: 3 });
const page = await ctx.newPage();
await page.goto(url);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
await page.screenshot({ path: '09-testing/screenshots/after/mobile/home-375.png', fullPage: true });
```

## Layers (all in scope; use existing tooling)

| Layer | Verify |
| - | - |
| Layout | no unintended horizontal overflow; no clipping/overlap/obscured content; sticky and fixed positions; safe areas; wrapping; overlay positions |
| Interaction | every nav item; drawer/sheet open-close-dismiss (button, backdrop, Esc, back); dropdowns by touch; tabs; contextual actions; back navigation; complete each major workflow end-to-end |
| Keyboard (virtual) | focus an input, keyboard opens, field stays visible, submit reachable, sticky footer not covering, dialog/sheet resizes, dismissal. Emulators approximate: test `visualViewport` logic and, when possible, a real device or BrowserStack-class service; record what was real |
| Accessibility | see [accessibility.md](accessibility.md) |
| Regression | the project's unit, integration, e2e, visual, lint, type and build, compared against the **baseline** |
| Desktop | same screens at 1280/1440/1920: nothing moved, hidden or broke |
| Performance | no layout thrash on resize, no large new bundle, animations on `transform`/`opacity`, check a throttled-CPU run for heavy screens |

New behaviour gets tests in the project's own style (a responsive nav test, an overflow
assertion), not a replacement framework.

## Evidence

Before/after screenshots per viewport class under `09-testing/screenshots/{before,after}/{mobile,
tablet,desktop}/`, named `<route>-<WxH>.png`. **Open and inspect them**; note what you saw in the
results files. Visual-diff tools supplement, never replace, looking.

Result files: `layout-results.md`, `interaction-results.md`, `accessibility-results.md`,
`regression-results.md`, `test-summary.md` (viewport matrix, counts, limitations). A test that
could not run is a limitation, not a pass.

## Phase 10 re-interrogation

Repeat the Phase 1 procedure on the changed app, then specifically: revisit each P0/P1 finding
(`p0-p1-revisit.md`: ID, how re-tested, result), each affected route, each shared component whose
change fans out. New problems become new MF IDs, prioritised, fixed if in scope. Loop until the
acceptance criteria hold or limitations are written down.
