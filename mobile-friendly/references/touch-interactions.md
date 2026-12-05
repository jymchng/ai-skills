# Touch and gesture architecture (Phases 6, 8)

## Targets and spacing

- Primary controls: about 44x44 CSS px (WCAG 2.2 AA minimum is 24x24 with spacing exceptions, 2.5.8;
  44x44 is the AAA/Apple guidance and the goal for primary actions; Material recommends 48dp).
- Enlarge the hit area without changing the look: padding, `::after` inset, `min-height`.
- >= 8px between adjacent targets; keep destructive actions away from frequent ones.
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

## Deliverable

`touch-interaction-specification.md`: target-size policy and tokens, state styles, which gestures
exist and their button alternatives, drag-and-drop approach, scroll-container policy, keyboard
handling plan.
