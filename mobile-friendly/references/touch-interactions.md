# Touch and gesture architecture (Phases 6, 8)

## Targets and spacing

- Primary controls: about 44x44 CSS px (WCAG 2.2 AA minimum is 24x24 with spacing exceptions, 2.5.8;
  44x44 is the AAA/Apple guidance and the goal for primary actions; Material recommends 48dp).
- Enlarge the hit area **without changing the look**: padding, `::after` inset, `min-height` — in
  that order of preference when layout is tight.
- >= 8px between adjacent targets; keep destructive actions away from frequent ones.

### Three ways a target rule goes wrong

1. **Painted box vs hit area.** A transparent `::after` with a negative `inset` grows the target
   without touching layout — the only safe option when a 44px painted button would overflow its
   container and push a neighbour off-screen. It is correct design; the check must measure the
   inset too, or it will fail a correct implementation.
2. **`min-width: min(44px, 100%)` on a flex child is circular.** The percentage resolves against
   a parent sized by its children; the engine shrinks the *container* to break the cycle, the
   children stay at their minimum, and the last one paints outside the panel (measured: 92px
   group, three 44px children, third out by 31px). Use flat `min-width: var(--target)` plus
   `max-width: 100%`.
3. **A floor on the child is not a floor on the parent.** 44px triggers inside a 36px-high tab
   list paint 11px outside the pill that highlights them, at every touch width. Raise the
   container's `min-height` with the child's, and prefer `height: auto`.

Scope size rules to `@media (pointer: coarse), (max-width: 767px)` when the desktop must not
regress; `pointer: coarse` alone is correct in principle but misses narrow desktop windows in
emulation, so pair it with a width condition and record why.
- Inline text links in paragraphs are exempt from the size rule but get adequate line height.

## Feedback and states

- Pressed (`:active`), focus-visible, disabled and loading states for every control; remove the
  300ms delay with `touch-action: manipulation` and a proper viewport meta.
- `-webkit-tap-highlight-color` may be restyled to match the brand, not removed without a
  replacement state.
- Hover styles go behind `@media (hover: hover)`; anything revealed on hover must be reachable by
  tap and by keyboard.

## Gestures

| Gesture | Use | Rule |
| - | - | - |
| Tap | Activate | The default for everything essential |
| Long-press | Context actions, drag lift | Never the only route; also a visible control/menu |
| Swipe | Dismiss sheet, row actions, carousel | Optional accelerator; every outcome has a button; do not conflict with OS/browser edge-back gestures |
| Pull-to-refresh | Refresh lists | Do not break native overscroll unless you provide it; offer a refresh button |
| Pinch/double-tap zoom | Maps, images | Leave page zoom enabled |
| Drag | Reorder, move | Needs an alternative (menu/buttons) and keyboard support |

**No essential action is available only through a gesture.**

## Scrolling and keyboard

- One scroll container per axis where possible; avoid nested vertical scrollers; if needed use
  `overscroll-behavior: contain` and make the inner one obvious.
- `touch-action` set deliberately on draggable/zoomable elements; use pointer events, not mouse
  or separate touch/mouse handlers.
- Virtual keyboard: use `interactive-widget` viewport hints where supported, `visualViewport`
  to lift pinned bars, `scrollIntoView({block: 'center'})` on focus when needed, and `dvh`; test
  on real iOS Safari and Android Chrome behaviour because emulators differ.
- Sticky/fixed footers must not cover the focused input or the submit button.
- Fixed chrome needs an explicit clearance contract per breakpoint: a floating dock above a
  fixed footer, or over a flowing document, will overlap unless the footer reserves the dock's
  height as padding and the dock offsets itself with `env(safe-area-inset-bottom)`. When the
  offset is set by an inline `style`, a stylesheet override needs `!important`; say why in a
  comment. Verify at **maximum scroll** by hit-testing every footer link
  (`document.elementFromPoint`) — a pointer-events test, not a `z-index` reading.
- Popovers anchored to a trigger drift to the screen edge when the trigger is not, because the
  collision handler pins them flush. Align to the trigger's end (`align="end"`) and set a
  collision padding of ~12px; assert the resulting gutter as a number.

## Deliverable

`touch-interaction-specification.md`: target-size policy and tokens, state styles, which gestures
exist and their button alternatives, drag-and-drop approach, scroll-container policy, keyboard
handling plan.
