# Verification harness (Phases 1, 8, 9, 10)

How to prove a mobile change is good when *looking* is not available, and how to make those
proofs repeatable. Written from a run that passed every gate in this skill and was then reported
by its user as "ugly" and "horrendous" — both true. Gates that check artefacts and traceability
say nothing about whether the result is correct.

## The uncomfortable fact this file exists for

An agent may be unable to see a rendered page. Reading a PNG as a file returns bytes, not pixels;
there may be no image-viewing tool in the session at all. When that is the case:

- **Say so, once, plainly, and do not substitute a claim you cannot support.** "I cannot see the
  render; every statement below is a DOM measurement" is a legitimate position. "Looks good" is
  not, and it is the failure this whole file is about.
- **Screenshots are still mandatory.** Capture them anyway: they are the artefact a human
  inspects later, and their existence plus your geometry numbers together are far stronger than
  either alone. A gate that requires screenshots should not be read as evidence you looked.
- **A green gate suite is not a visual verdict.** Treat "all gates pass" as "the structure is
  sound", nothing more. Say that sentence to the user too, so the bar for their own review is
  set honestly.

## Prose is not a gate

A results file that says "layout verified at all viewports" cannot fail. It is a claim, not a
test, and it will keep saying that after a regression is introduced — including by the agent
that wrote it, minutes later.

So every verification claim needs three things:

1. **A repeatable assertion.** A script that computes a proposition and **exits non-zero** when
   it is false. Not a screenshot, not a paragraph.
2. **Numbers it prints.** Threshold, observed value, and the failing element when it fails.
3. **A stable verdict line** that the artefact quotes verbatim, e.g.
   `VERDICT: PASS 248/248 checks (9 viewports)` — see the contract at the end of this file.

A prose-only results file is a limitation, and must be labelled as one. If the project's own
tests already cover the behaviour, use them; this harness is for the mobile-specific properties
(geometry, targets, overlay semantics) that unit tests do not reach.

## Twelve traps, each measured in a real run

Each of these produced a defect that every artefact-level gate had already passed. They share one
shape: **the thing measured was not the thing being claimed.**

### Trap 1 — widest-element overflow misses container overflow

`elements whose right edge is past innerWidth` is the standard probe and it found nothing wrong
with an icon-button row that overflowed its container by 313px. The row's children were out of
the *container*, not off the *screen* — and a fixed overlay with `overflow: hidden` clipped them,
so the page-level probe could not see them at all.

Assert overflow **per container**: for each scrolling or clipping ancestor, compare each child's
border box against the parent's padding box. Also assert the page's `scrollWidth <= innerWidth`
separately; both are real, and they fail independently.

### Trap 2 — dormant DOM is not tested DOM

"0 unnamed controls" was reported while nine icon-only buttons inside the app's panels had no
accessible name. The panels were code-split and **not mounted** until the user opened them, so no
scan of the loaded document could ever have seen them.

A page is not a screen. Enumerate every **surface** — tab, panel, drawer, dialog, popover,
accordion section, sub-route of a wizard — open it, then scan and assert *inside* it. Any
assertion made once per route is silently scoped to whichever surface happened to be visible.

### Trap 3 — measuring the proxy instead of the property

The rule was "44px targets". The implementation kept the painted control at 36px and extended the
touch area to 44px with a transparent `::after` — a technique this skill recommends, because a
44px painted button did not fit and clipped the menu button off-screen.

The check then reported failures, because it measured the painted box. The property is the
**effective hit area**. Read the `::after`'s computed `top/right/bottom/left` and add the inset to
the box; measure the box only when no such overlay exists. A gate that measures the proxy will
either fail a correct implementation or pass an incorrect one — and its author will believe it.

### Trap 4 — self-verification

After fixing something, the agent re-runs *its own* audit. If that audit had a blind spot, the
run reports success and the blind spot survives — that is exactly how Trap 2 outlived the first
"0 unnamed controls" result. Independently of the fix script, re-derive the numbers from a
separate tool (`curl`, a second script, the project's test suite, a different viewport engine),
and/or ask the user to look. Prefer at least one witness the fix's author did not write.

### Trap 5 — `min(44px, 100%)` on a flex child is circular

Written to mean "at least 44px, but never wider than the box". On a control inside a
shrink-to-fit flex item, `100%` resolves against a container whose width is itself determined by
those children. The engine breaks the cycle by shrinking **the container**, leaving the children
at their minimum: a group measured 92px wide holding three 44px children, and the third painted
31px outside the panel.

Use a flat `min-width: var(--target)` plus `max-width: 100%`. The `max-width` caps the painted
box without feeding the container's sizing back into the child. If you inherit a `min()` with a
percentage, treat it as a bug until measured.

### Trap 6 — a floor on the child, no floor on the parent

Every tab trigger was correctly 44px tall; the tab list stayed `h-9` (36px, a fixed height, not a
minimum), so each trigger painted **11px outside its own pill** on both edges, at every touch
width. The component that *highlights* the selection no longer contained it.

When you raise a child's floor, raise the parent's. Fixed `height` on a container is hostile to
min-heights inside it; prefer `min-height` and `height: auto`.

### Trap 7 — `::after` is the only growth that costs no layout

`min-width`/`min-height` on a bare `button` changes layout, and layout is what clips the menu
button. A transparent, absolutely-positioned `::after` with a negative `inset` grows the **hit
area** alone and cannot move anything. When a painted control must stay small but the target must
be 44px, this is the tool. Verify it with a real touch event just outside the painted box, not
with the computed style alone.

### Trap 8 — inline `style` beats a stylesheet rule

A responsive fix expressed as a normal stylesheet rule silently lost to the component's inline
`style={{ bottom: ... }}` (an inline declaration outranks any selector). The measurement was
unchanged, and it was only caught because the measurement was re-run. If the value is set inline,
the override needs `!important` or a refactor — and if you use `!important`, say why in a comment.

### Trap 9 — fixed chrome needs clearance contracts

A fixed bottom bar and a fixed footer both pinned to the bottom edge will overlap; a floating bar
over a document will sit on top of whatever is last in it. A `z-index` comparison does not reveal
this, because both are "on top" of the page. Assert it directly:

- at **maximum scroll**, `document.elementFromPoint(centre of each footer link)` must return that
  link;
- the link's box must not **intersect** the bar's box (a link wholly above or wholly below the
  bar is fine — the desktop case has the bar above the footer and is correct);
- and every fixed element's offset must be defined in terms of what is actually underneath it,
  per breakpoint, including `env(safe-area-inset-bottom)`.

For a flowing (non-fixed) footer under a floating bar, reserve the bar's height as padding on the
footer. Content is what must clear the bar, not the box.

### Trap 10 — popups positioned against their trigger drift to the edge

A popover `align="center"` on a ~44px trigger at the far right of a bar becomes a 192px panel
centred on a point 22px from the screen edge; the collision handler then pins it **flush against
the edge** (measured gutter: 0px). Align to the trigger's end, and set a collision padding
(>= 12px) so a future trigger position cannot reintroduce the flush edge. Assert the gutter as a
number: `min(left, viewportWidth - right) >= threshold`.

### Trap 11 — viewport-derived heights inside a container

`max-h-[calc((100vh-400px)/2)]` and `height: calc(100vh - 56px - 48px - 52px - 56px)` hard-code a
guess about surrounding chrome. When the chrome changes — or the panel is not full-screen — the
guessed number is wrong in both directions: dead space on a tall screen (measured: two 120px boxes
in a 573px panel), and zero-height boxes on a short one.

Size interior regions from their **container** (`flex-1` + `min-h-0`), not from `vh`. Keep `dvh`
for genuine full-screen shells. Assert it: no `100vh`/`vh` in the `max-height` of an inner region,
and the last region must reach near its container's bottom edge.

### Trap 12 — a fix in one place is a fix nowhere

The same `min()`/`min-width` mistake existed in a header, a panel toolbar, a dock and a tab
list. Fixing the reported instance left the class alive; it resurfaced one user report at a time,
each looking like a new bug.

When a defect has a **causal class** (a selector, a helper, a shared component, a CSS technique),
grep for the class and fix every instance, then assert the class is gone: e.g. assert that no
non-zero `min-width` computes to a value containing a percentage inside a flex child.

## Building the harness

Keep it in the repository (`scripts/`, not the artefact directory) so it survives the run and
becomes a **project gate**, not a one-off. Requirements a reviewer will care about:

- **One entry point**, non-zero exit on any failure, and a summary count (`248/248`).
- **A viewport matrix** covering the skill's list plus a short-landscape case; state which.
- **Named checks with IDs** (`L1`, `A2`, `C3`) so a results file can cite them and a failure is
  locatable. Print `PASS`/`FAIL` with the measured value.
- **JSON output** beside the printed verdict, for the artefact directory.
- **Ancestor-aware assertions**, not viewport-only ones (Trap 1).
- **Surface iteration** for tabs, panels and overlays (Trap 2).
- **Stable selectors** for the harness's own hooks: prefer `data-*` attributes rendered by the
  component (e.g. `data-panel-overlay`, `data-bottom-dock`, `data-run-action="clear"`) over
  positional selectors that a restyle will break.
- **A waivers list**, so a deliberate exception is declared once with a reason and a count, rather
  than the threshold being quietly relaxed. Waivers must be visible in the output.

## Retrofitting a dev-server wasteland

Practical notes that cost time in the run this file is drawn from:

- Served CSS can go stale after a global stylesheet edit. If a change "does nothing", stop
  editing: kill the server, clear the build cache, restart, and re-measure before concluding
  anything.
- A long-lived dev server accumulates a dev-overlay portal that intercepts pointer events and
  makes taps fail with "element intercepts pointer events". The same restart clears it. Do not
  mistake it for a layout bug — and do not let it silently invalidate an interaction test.
- Heavy sweeps over many viewports take tens of minutes. Budget for it, and never start one
  before the edits it measures have landed; two full sweeps were discarded for exactly that.
- Prefer non-interactive probes (evaluate geometry) for *measuring*, and only use real
  click/tap when **asserting reachability** (Trap 3, Trap 7).

## The verdict contract

A results artefact should contain one machine-checkable line, matched by the skill's gate:

```
VERDICT: PASS 248/248 checks (9 viewports) — scripts/mf-layout-audit.mjs
```

Gates accept `PASS` with a non-zero total and reject `FAIL`, so the artefact cannot claim a pass
the harness did not report, and a harness that has not run cannot be summarised from memory. Do
not type the line by hand; let the tool emit it from the numbers it just printed:

```bash
python3 <skill>/scripts/mf.py verdict --results layout-results.md \
  --checks 248 --fail 0 --viewports 9 --script scripts/mf-layout-audit.mjs --write
# VERDICT: PASS 248/248 checks (9 viewports) — scripts/mf-layout-audit.mjs
```

`--fail K` renders `PASS <N-K>/<N>` and exits 1, so a red harness cannot be pasted in as a green
one. If the harness could not run at all, write instead:

```
VERDICT: NOT RUN — <reason>
```

in `09-testing/limitations.md`, and say the same in the report. An unrun harness is a limitation,
never a pass.

## What the harness still cannot tell you

Geometry, containment, target size, naming and hit-testing are computable. **Taste is not.** The
run that produced this file fixed every measured defect and still needed its user to judge the
result, because "the numbers are sound" and "it looks right" remain different claims. Say which
one you are making.
