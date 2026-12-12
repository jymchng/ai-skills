# Global shell — layout, header, navigation, footer

Build the frame every route sits in before implementing routes. The shell should be visually
close to the reference before individual pages exist, because every page inherits its
constraints.

## Implement

- Root layout: document structure, fonts, theme, global CSS and tokens.
- Header: logo, primary navigation, actions, sticky behaviour.
- Mobile navigation: the observed pattern — drawer, sheet, tab bar or collapse.
- Footer: columns, links, legal, social.
- Container widths, section rhythm, background treatments.
- Global loading, error and not-found handling.

## Output

`11-global-shell/global-shell.md` naming what was built, and the files it changed. Then
`rw.py gate global_shell`.

## Failure modes

- Building each page in its own copy of the header. That is the source of the drift the
  component system exists to prevent.
- A desktop nav shrunk into a phone: use the observed mobile pattern.
