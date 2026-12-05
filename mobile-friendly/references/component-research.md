# Design and component research (Phase 5)

Runs **after** the proposal. The question is "what does this product need?", never "which library
is popular?".

## Order of preference

1. What the project already has (component library, headless primitives, CSS framework,
   existing drawer/dialog/menu/table). Extend or adapt first.
2. Platform features: CSS (container queries, `dvh`, `env(safe-area-inset-*)`, `overscroll-behavior`,
   `scroll-snap`), native `<dialog>`, popover API, `<details>`, `inputmode`/`enterkeyhint`. Check
   browser support for the project's audience.
3. A small headless/accessible primitive already compatible with the stack.
4. A new dependency, only with a recorded reason a 1-3 do not suffice.

## Requirement-driven research

Per ENH, list requirements (e.g. "bottom sheet with focus trap and swipe-to-dismiss, keyboard
accessible, works with our router") and evaluate candidates against:

accessibility (focus management, roles, keyboard, screen reader); touch support; framework and
version compatibility; maintenance (last release, open critical issues); bundle size and
tree-shaking; theming/customisation against existing tokens; SSR/hydration behaviour if relevant;
dependency footprint; mobile performance; documentation; licence.

Candidates to consider when they match the stack (not a shopping list): Radix UI, React Aria,
Headless UI, shadcn/ui (copy-in components), Ark UI, Melt UI / Bits UI (Svelte), Vuetify/PrimeVue/
Reka UI (Vue), Angular CDK/Material, Mantine, Chakra, MUI, Ionic components, Bootstrap, DaisyUI.
Vaul-style drawers, TanStack Table, and `react-day-picker`-class pickers are examples of
single-purpose parts. Verify each exists, is maintained, and supports your framework **version**.

## Sources and honesty

Authoritative first: official docs and changelogs, W3C/WAI-ARIA Authoring Practices, WCAG 2.2,
MDN, framework docs, maintained repositories, credible design systems (Material, Apple HIG,
GOV.UK, Carbon, Polaris), then real product examples. Record URL, what you used it for, and the
date in `reference-sources.md`. If you cannot browse, write `No web access:` and mark every
version- or API-specific claim as unverified; do not invent capabilities. Check the installed
package's own types/docs in `node_modules` when offline.

## Interaction patterns to evaluate against the product

Hamburger/drawer, bottom navigation, tab bars, slide-over panels, bottom sheets, full-screen
dialogs, overflow toolbars, contextual action menus, FABs, sticky action bars, swipe actions,
pull-to-refresh, touch drag-and-drop with a non-gesture alternative, progressive disclosure,
adaptive navigation. See [navigation-patterns.md](navigation-patterns.md) and
[component-adaptation.md](component-adaptation.md). Do not apply one navigation pattern
universally.

## Visual direction

Decide from the observed identity: more whitespace, grouping, hierarchy, contrast, spacing
consistency, clearer affordances, less noise. Do not add effects the product does not already use.

## Outputs

`design-system-analysis.md`, `component-research.md`, `interaction-pattern-research.md`,
`library-evaluation.md`, `component-decision-matrix.md` (Reuse / Adapt / Build / Add dependency /
Reject per requirement, each tied to an ENH), `reference-sources.md`.
