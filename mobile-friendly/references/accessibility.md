# Accessibility (Phases 1, 6, 9)

Target WCAG 2.2 AA where applicable. Mobile changes frequently *create* regressions here (new
drawers, icon-only buttons, hidden-then-shown content), so test them as new components.

## Checklist for the mobile layer

- **Semantics:** real `button`, `a`, `nav`, `main`, `dialog`, headings in order; ARIA only where
  HTML cannot express it, following the WAI-ARIA Authoring Practices pattern.
- **Names:** every icon-only control has an accessible name (`aria-label`/visually hidden text);
  names match visible labels (2.5.3 Label in Name).
- **Keyboard:** all functions operable without a pointer (2.1.1); no trap except modal focus
  trap with exit (2.1.2); logical order matching the visual order (2.4.3); visible focus that is
  not hidden by sticky bars (2.4.11 Focus Not Obscured).
- **Overlays:** focus moves in, stays in, returns to the trigger; `Esc`/close button/back dismisses;
  background is inert; `aria-modal`/`role=dialog` with a label.
- **Targets:** 2.5.8 minimum 24x24 (or spacing); aim for 44x44 on primary controls.
- **Gestures:** single-pointer alternatives for path/multi-point gestures and drag (2.5.1, 2.5.7).
- **Reflow and zoom:** content reflows at 320 CSS px (1.4.10) and with 200% text (1.4.4); no
  disabled zoom; text spacing overrides do not clip (1.4.12).
- **Orientation:** do not lock orientation (1.3.4).
- **Contrast:** 4.5:1 text, 3:1 large text and UI components/focus indicators (1.4.3, 1.4.11),
  including pressed/disabled/dark-mode states.
- **Not colour alone** for status, selection and errors (1.4.1).
- **Forms:** programmatic labels, instructions, `autocomplete` on identity fields (1.3.5), errors
  identified in text and associated with fields (3.3.1, 3.3.3), no redundant entry (3.3.7),
  accessible authentication (3.3.8).
- **Motion:** respect `prefers-reduced-motion`; no auto-playing movement without a control (2.2.2).
- **Status messages:** toasts/loading use `role=status`/`alert` appropriately (4.1.3).
- **Consistent help/navigation:** same relative order across pages (3.2.3, 3.2.6).

## How to verify (and what you may claim)

1. Automated: axe-core / Lighthouse / pa11y via the project's tooling or `@axe-core/playwright`,
   at mobile and desktop viewports, on each state (open drawer, open dialog, error state).
2. Manual keyboard pass through every changed flow.
2b. **Scan inside every surface.** Names, roles and focus order must be checked with each panel,
   drawer and dialog *open*, not only on the route's default view: code-split surfaces are not
   in the DOM until opened, which is how nine icon-only buttons passed a "0 unnamed controls"
   check. `surface-inventory.md` (Phase 1) is the list; gates 9-10 require each key to be
   re-tested.
3. Screen reader spot-check where available (VoiceOver iOS/macOS, TalkBack, NVDA) for new
   overlays and navigation. If none is available, say so.
4. Contrast and target-size measurement for new/changed components. For targets, measure the
   **effective hit area** including a transparent `::after` inset, and confirm with a real tap
   just outside the painted box — the painted box is a proxy, and this skill recommends
   enlarging targets without enlarging it.

Automated tools find roughly a third of issues. Report exactly what was run: "axe: 0 violations on
12 states; keyboard pass done on drawer and checkout; no screen reader available" — never "WCAG
compliant".
