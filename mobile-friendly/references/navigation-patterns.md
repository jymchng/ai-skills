# Navigation patterns (Phases 5-6)

Pick from the product's information architecture, not from habit. Write the choice and the
rejected alternatives into `navigation-proposal.md` / `navigation-architecture.md`.

| Pattern | Fits | Watch out for |
| - | - | - |
| Bottom tab bar (3-5 destinations) | Content/consumer apps with a few peer sections used constantly | >5 items; destructive or rare items; collides with browser chrome and home indicator (safe area); needs a "More" tab for the rest |
| Navigation drawer (hamburger) | Admin/SaaS apps with many sections or nested groups | Hidden navigation lowers discoverability; show current location in the header; focus trap, Escape/back closes, scroll lock |
| Compact top bar + menu | Marketing sites, docs | Keep CTA visible; sticky header height (<~56px); anchor offset (`scroll-margin-top`) |
| Collapsible rail / icon + label on tablet | Tablet portrait/landscape | Icon-only needs accessible names and tooltips that work on tap |
| Tabs / segmented control | Switching peer views inside a page; multi-panel workspaces (list / detail / inspector) | Preserve state per tab; avoid nested tab bars |
| Focused panels with a back stack | Master-detail, inbox, kanban column -> card | Back button and browser back agree; deep links open the right panel |
| Bottom sheet / slide-over | Contextual actions, filters, inspectors | Not for long forms; always a visible close; do not stack sheets |
| Full-screen dialog/page | Create/edit flows, complex pickers | Keep context (title, back/close); preserve entered data on dismiss |
| Overflow ("more") menu | Secondary toolbar actions | Never hide the only path to an essential action |
| Floating action button | One dominant creation action | Do not cover content or the keyboard; one per screen |

## Rules

- All primary destinations reachable in one or two taps from anywhere; nothing reachable only on
  desktop.
- Always show where the user is: active item, page title, breadcrumb or back label.
- Back navigation: the browser/OS back button behaves predictably; app back arrows do not
  contradict it; overlays that represent a "place" (a detail sheet) may push history, transient
  ones (menus) do not.
- Deep links and reloads restore the same screen; state kept in the URL where the desktop did.
- The mobile navigation uses the same route table and permission checks as desktop (no second
  list to drift). Role-gated items stay gated.
- Keyboard and screen-reader operable: a real `<nav>` with labelled landmarks, toggle button with
  `aria-expanded`/`aria-controls`, focus moves into and returns from the drawer, `Esc` closes.
- Avoid deep hierarchies; flatten or search instead of a fourth level.
- Do not use one pattern everywhere: content-heavy -> bottom nav; admin with many sections ->
  drawer; multi-panel productivity -> focused panels; docs/marketing -> compact header + menu.

## Active route and orientation

Mark the active item with more than colour (`aria-current="page"`, weight, indicator). Keep the
header title in sync with the route; truncate with an accessible full name.
