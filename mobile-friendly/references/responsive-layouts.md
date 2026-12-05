# Responsive layout strategy (Phase 6)

## Breakpoints come from content

Resize the real pages and note where a layout *breaks* (text measure, column crush, nav
overflow); set breakpoints there, expressed in `em`/`rem` or tokens the project already has. Do
not copy framework defaults or target device models. Typical outcomes are 2-4 breakpoints; define
behaviour per range rather than per pixel:

| Range | Concern |
| - | - |
| < ~360 (small phone) | Nothing may overflow; shorten labels; single column |
| ~360-480 (phone) | Primary target; thumb-reachable primary action |
| ~480-768 (large phone / small tablet portrait) | Two-column forms and card grids may begin |
| ~768-1024 (tablet) | Often a distinct layout: collapsible rail, split view portrait/landscape |
| 1024+ (desktop) | Existing layout preserved |

## Techniques

- **Mobile-first** media queries if consistent with the project; otherwise follow its direction
  and stay consistent.
- Flexbox/Grid with `minmax()`, `auto-fit`; `min-width: 0` on flex/grid children that must shrink
  (the usual cause of overflow); `overflow-wrap: anywhere` for user content.
- **Container queries** for components that live in variable-width slots (cards, widgets,
  panels), media queries for page-level structure.
- Fluid type and spacing with `clamp()`; keep body text at >= 16px so iOS does not zoom on input
  focus (inputs must be >= 16px).
- `100dvh`/`svh`/`lvh` instead of `100vh` for full-height shells; `min-height` over `height`.
- Size **interior** regions from their container (`flex-1` + `min-h-0`), never from `vh`. A
  `max-height: calc((100vh - 400px)/2)` is a guess about chrome above and below: it leaves dead
  space on a tall screen (measured: two 120px boxes in a 573px panel) and collapses on a short
  one. `dvh` is for genuine full-screen shells only.
- A fixed `height` on a container is hostile to `min-height` on its children; a child's floor
  must be reflected in the parent, or the child paints outside the element meant to contain it.
- Safe areas: `viewport-fit=cover` plus `env(safe-area-inset-*)` on fixed bars and sheets.
- Logical properties (`padding-inline`, `margin-block`) for RTL readiness.
- `overscroll-behavior: contain` on drawers/sheets/inner scrollers; avoid scroll traps.
- Avoid fixed widths and heights, absolute positioning for layout, and device sniffing.
- Respect `prefers-reduced-motion`, `prefers-color-scheme`, and `pointer: coarse` / `hover: none`
  (not as a stand-in for width: a large touch tablet is still touch).

## Page structure patterns

Stack columns in reading-priority order (DOM order = visual order where possible); collapse
secondary panels into disclosure, tabs, drawers or sheets; keep the page title and primary action
visible; cap line length (~45-75 characters); reduce density by progressive disclosure, never by
deleting information.

Fixed and floating chrome forms a contract, not a stack: anything pinned to an edge needs to
declare what it clears, per breakpoint, including safe areas. Below the navigation breakpoint a
floating dock and a document-ending footer are the classic collision — the footer's content must
clear the bar, which usually means `padding-bottom` on the footer rather than moving the bar.

## Do not

Ship `maximum-scale=1` or `user-scalable=no`; hide content with `display:none` as the only
mobile strategy; add a second parallel "mobile site" of components when one adaptive component
will do; override global CSS in ways that bleed into unrelated screens.

Output: `06-mobile-architecture/responsive-architecture.md` with the justified breakpoints and
what changes in each range.
