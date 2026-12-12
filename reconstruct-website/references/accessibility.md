# Accessibility — verified, not assumed

Check semantic HTML, keyboard navigation, focus states and order, labels, ARIA where it is
genuinely needed, contrast, heading hierarchy, link/button semantics, form accessibility and
dialog accessibility. Do not sacrifice accessibility to reproduce an inaccessible reference
pattern — provide the accessible equivalent and note the deviation.

## Verify

- Tab through each implemented route: focus is visible, ordered and not trapped.
- Every interactive control has an accessible name.
- Form fields have labels and error messages tied to them.
- Dialogs and drawers move focus in, contain it, and return it on close.
- Colour contrast meets WCAG 2.2 AA for text and meaningful UI.
- Headings form a sensible outline; landmarks are present.
- Reduced-motion preferences are respected.

Record automated results (axe or equivalent) and what you verified manually. Never claim
conformance you did not test.

## Output

`18-accessibility/accessibility.md`. Then `rw.py gate accessibility`.

## Failure modes

- Running an automated scanner and reporting its clean result as full accessibility.
- Reproducing a `div` with a click handler because the reference has one.
