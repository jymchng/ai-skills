# Design system — tokens from measurements

Translate the measured visual language into reusable tokens and a component map. Every token
must trace back to an observation; nothing arrives from taste.

## Tokens

- Type scale: sizes, line heights, weights, tracking, and the role of each step.
- Spacing scale from the measured base unit.
- Colour roles (foreground, muted, background, surface, border, accent, destructive) with the
  exact values sampled from the reference.
- Radii, shadows, borders.
- Breakpoints and container widths.
- Motion: durations, easing, reduced-motion behaviour.

Store them where the target stack expects (`globals.css` custom properties, a Tailwind theme,
a tokens module) rather than inventing a parallel system.

## Component map

| Reference element | Component | Variants | States |
| - | - | - | - |
| Product card | `ProductCard` | default, compact | hover, loading, sold-out |
| Primary button | `Button` | primary, ghost | hover, focus, active, disabled |

The map is the contract `component_system` implements. Default styling of a primitive is not
acceptable when the reference differs from the primitive's defaults.

## Output

`08-design-system/design-system.md`, `tokens.md`, `component-map.md`. Then
`rw.py gate design_system`.

## Failure modes

- A token table with ranges ("16–18px") instead of a decision plus the evidence.
- A component per page section with no reuse map; the shared library then never forms.
