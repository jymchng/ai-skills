# Component adaptation rules (Phases 6, 8)

For every component touched, write the explicit mobile behaviour into
`component-behaviour-specification.md`, tied to ENH IDs. Defaults below are starting points;
override with evidence from interrogation.

| Component | Mobile behaviour |
| - | - |
| Buttons / icon buttons | >= 44x44 target (can exceed the visible glyph with padding), >= 8px gap between adjacent targets, visible pressed + focus states, icon-only only when universally recognisable **and** has an accessible name; destructive actions are confirmed or undoable and spaced from primary ones |
| Header / toolbar | Fewer controls: keep title, back/menu, the primary action; move secondary actions to an overflow menu or sheet; never leave an action with no path |
| Sidebar | Becomes drawer/tab/bottom nav per [navigation-patterns.md](navigation-patterns.md) |
| Right-side inspector / detail pane | Slide-over, bottom sheet or full-screen detail with back |
| Multi-column workspace | Focused single panel + switcher (tabs/segmented), remembering state; or stacked sections |
| Hover menus / tooltips | Tap-triggered popover/menu; tooltip content also available on focus and via visible text or an info control |
| Modal dialog | Bottom sheet or full-screen on small viewports; max-height `dvh` minus safe areas; internal scroll with fixed header/footer; focus trap, `Esc`/back/close button, `aria-modal`; background inert + scroll lock |
| Drawer / sheet | Define direction, dismissal (button, backdrop, swipe where supported, Esc/back), `overscroll-behavior: contain`, focus return, one level only |
| Tables / data grids | Decide per table: (a) horizontal scroll with sticky first column, visible scroll affordance and shadow edge; (b) card/list per row with labelled fields in priority order; (c) column prioritisation with an expandable row/"columns" control. Never silently drop essential columns; keep row actions reachable; keep sort/filter |
| Forms | One column; labels above fields (associated with `for`/`aria-labelledby`); correct `type`, `inputmode`, `autocomplete`, `enterkeyhint`; inputs >= 16px font; field errors adjacent and announced; sticky submit bar must not cover the focused field (`scroll-padding-bottom`, `dvh`, visual viewport); preserve data on accidental close (confirm or persist); show submit progress/success |
| Select / combobox / date and time pickers | Native controls where good; otherwise accessible sheets with large options and search; avoid tiny calendar cells (>= 44px) |
| Tabs | Scrollable tab list if many, active tab scrolled into view, `role=tablist` semantics, swipe only as an extra |
| Accordions / disclosure | Preferred tool for progressive disclosure; keep the header a full-width target |
| Toasts / notifications | Out of the keyboard and sticky bars' way, long enough to read, dismissible, `role=status`/`alert`; not the only place an error appears |
| Pagination / infinite lists | Large "load more"/page controls; keep position on back navigation |
| Search / command palette | Full-screen search with keyboard open and results visible; mobile entry point (icon) since there is no shortcut key |
| Charts / data viz | Reflow to the width; readable labels (>= 12px), tap-for-tooltip, tabular fallback; simplify series by choice, not by hiding data without a path |
| Rich-text / code editors | Evaluate honestly: full-screen focused editing, toolbar that wraps or scrolls and sits above the keyboard, no required hover/keyboard shortcuts. If a complete editor is infeasible, preserve at least view + essential edit and record the limitation |
| Drag-and-drop | Touch-capable (pointer events, long-press to lift, auto-scroll, no scroll hijack) **plus** a non-drag alternative (move menu, up/down buttons) |
| Kanban / boards | One column in view with a column switcher, or snap-scrolling columns; card actions via menu; move-to-column action without dragging |
| File explorers / terminals / chat | Tree -> drill-down list with breadcrumb/back; terminal in full-screen with an extra-keys bar; chat composer pinned above the keyboard with `visualViewport` handling |
| Sticky elements | Budget total fixed chrome (<~25% of viewport height with keyboard closed), account for safe areas, ensure anchors and focused fields scroll clear of them |

## Implementation notes

- Prefer one adaptive component (`ResponsiveDialog` rendering dialog on desktop, sheet on mobile)
  over two parallel trees; introduce an abstraction only when two or more call sites need it.
- Drive the switch with CSS where possible; use a media-query hook only when the component
  structure must change, and avoid layout flash on SSR (render both and hide with CSS, or use the
  container's initial width).
- Keep the data model, handlers and permissions single-sourced; only presentation adapts.
