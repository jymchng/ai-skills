# Responsive pass — verify the implemented layouts

Test the implementation at every configured viewport. Do not shrink the desktop build and call
it responsive; check how the reference actually changes at each breakpoint and match it.

## Check

- Navigation, grids, typography, spacing, cards, tables, forms, images, overlays, menus.
- Overflow and horizontal scroll; clipping and overlap.
- Touch targets at touch viewports (~44×44 CSS px).
- Sticky and fixed elements; safe areas.
- Text wrapping and truncation.

## Output

`15-responsive-pass/responsive-pass.md`: a row per route and viewport with pass/fail and the
evidence. Then `rw.py gate responsive_pass`.

## Failure modes

- Checking only the narrowest viewport.
- Fixing overflow by hiding the overflowing element instead of making it fit.
