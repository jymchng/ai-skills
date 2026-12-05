# Surface inventory (Phase 1)

A **surface** is anything not already in the DOM: a tab panel, a code-split panel, a drawer, a
sheet, a dialog, a popover, a context menu, an accordion section, a wizard step, an inline edit
mode, a toast region. Anything mounted only after a tap must appear here, because a per-route
scan can never see it — and that is exactly where unnamed buttons, clipped toolbars and
overlapping chrome hide.

Keep the header row; `mf.py gate 1` reads it. Keys are stable kebab-case identifiers, unique
across the table, because Phases 9–10 match them by name.

| Key | Surface | Route | How it opens | Opened | Scanned |
| - | - | - | - | - | - |

<!-- Example row (in a comment so it never counts as a real one):
| output-console | Output panel, console tab | /builder | dock button "Output", then tab "Console" | yes | L1 no child spilling its container; A1 every icon button named; D3 triggers inside the tab pill |
-->

## Rules

- **Opened** must be `yes`. `no` fails gate 1: open it, or record the reason in
  `01-interrogation/limitations.md` (signed-in only, third-party frame, ...).
- **Scanned** names the assertions actually run *inside* the surface. "Looks fine" is not a
  scan; name the property and, where a harness covers it, its check ID.
- One row per **state that changes the layout**, not per component: a panel holding a table has
  empty, loading, error and long-content states, and a toolbar may clip in only one of them.
- Re-test every row after implementation and name its key in `09-testing/` and
  `10-final-report/`; gate 9 and gate 10 reject results that never mention one.
- If the application genuinely has no such surface, delete the table and write `No surfaces:`
  followed by the evidence that supports it.
