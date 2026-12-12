# Content and assets — inventory with a reuse decision

Inventory logos, icons, images, illustrations, fonts, video, SVGs, backgrounds, badges and
avatars. Measure real dimensions and formats — never invent them — and decide, per asset,
whether it may be reused or must be recreated.

## Per asset

- What it is, where it appears, and at which viewport.
- Real intrinsic size and rendered size; format; responsive variants.
- Source and licence/basis for reuse.
- Decision: reuse as-is, recreate (with the approach), or omit (with the reason).

Copying a brand's logo or proprietary illustration is usually a legal problem, not a technical
one. Note the basis explicitly; "we found it on the site" is not a basis.

## Fonts and icons

List families, weights, licences and hosting for fonts, and the icon set, grid, stroke and
sizes for icons. These feed the design system, so record the concrete values.

## Output

`05-content-assets/asset-inventory.md` and `reuse-and-licensing.md`. Then
`rw.py gate content_assets`.

## Failure modes

- Downloading a whole asset directory and calling it an inventory. The inventory needs the
  reuse decision and the measured sizes.
- Using a font without recording its licence, then shipping it.
