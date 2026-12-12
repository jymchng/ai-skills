# Responsive research — observe each viewport

Study the same surfaces at every configured viewport. Do not infer mobile behaviour from a
desktop screenshot; a narrower desktop is not a mobile design.

## Observe

- Breakpoint intervals and what changes at each.
- Reflow, order changes, alignment, stacking.
- Visibility: what is hidden, collapsed, moved into a drawer or tab.
- Text wrapping, truncation, clamped lines.
- Image cropping and art direction.
- Overflow, horizontal scroll, sticky and fixed elements.
- Touch targets, tap spacing, safe areas.
- Reduced-motion behaviour and the mobile menu.

## Configure viewports

The defaults are mobile 390×844, tablet 768×1024 and desktop 1440×900. Change them at init
instead of quietly ignoring one:

```bash
python3 <skill>/scripts/rw.py init --url https://example.test --target . \
  --viewport mobile:375x812:touch --viewport tablet:768x1024:touch --viewport desktop:1440x900
```

Every viewport you configure must be mentioned in `responsive-research`'s documents, and its
cells need evidence. If a viewport genuinely cannot be observed, say so in `limitations.md` in
that phase directory; the gate accepts a documented limitation rather than a silent skip.

## Output

`06-responsive-research/responsive-observations.md`, `breakpoints.md`, `screenshots/`. Then
`rw.py gate responsive_research`.

## Failure modes

- One "responsive" screenshot at 390px standing in for the whole matrix.
- Recording breakpoints as device names without the pixel intervals where behaviour changes.
