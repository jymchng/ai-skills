# Component system — the shared library

Identify the repeated patterns from the component map and implement them once: buttons,
cards, badges, inputs, selects, dialogs, dropdowns, tabs, tables, pagination, navigation
items, breadcrumbs, and the empty/loading/error states.

## Rules

- Prefer the target stack's primitives, customised to the measured tokens; default styling is
  not acceptable when it differs from the reference.
- One component per repeated pattern. A second copy with a slightly different padding is a bug.
- Props and variants should come from the component map, not from whichever page was open.
- Accessibility is part of the component: focus states, labels, roles and keyboard behaviour
  belong here, not in a later patch.

## Output

`12-component-system/component-system.md` listing each component, its variants and where it is
used. Then `rw.py gate component_system`.

## Failure modes

- Building components per page and calling that a system at gate time.
- Shipping variants nobody uses and omitting the ones the reference shows.
