# Findings

<!-- Phase 2. One `## MF-NNN — Title` block per finding. `mf.py gate 2` parses this file.
     Required `- Field:` lines: Route, Component, Viewport, Category, Severity (P0-P3),
     Reproducibility, Confidence (High/Medium/Low). Required sections: Current Behaviour,
     Expected Behaviour, Evidence (with a `Screenshot:` or `Source:` line), User Impact.
     Categories: Navigation, Layout, Information architecture, Responsive behaviour,
     Touch interaction, Accessibility, Typography, Visual hierarchy, Content density, Forms,
     Tables and data presentation, Overlays, Scrolling, Performance, Feature discoverability,
     Workflow efficiency, Error handling, Browser compatibility, Orientation, Keyboard interaction.
     Severity: P0 core workflow blocked | P1 important feature degraded | P2 needless effort
     | P3 minor. The example below is inside a comment and is ignored. If there truly are none, write `No findings:` and why. -->

<!-- EXAMPLE (copy outside this comment):

## MF-001 — Example: navigation is inaccessible on mobile

- Route: /dashboard
- Component: PrimarySidebar
- Viewport: 375x812
- Category: Navigation
- Severity: P0
- Reproducibility: Always (steps in reproduction-steps.md#mf-001)
- Confidence: High

### Current Behaviour

The sidebar is hidden below 768px and nothing replaces it.

### Expected Behaviour

Every primary section is reachable through a mobile navigation mechanism.

### Evidence

- Screenshot: screenshots/dashboard-375.png
- Source: src/components/PrimarySidebar.tsx:42 (`hidden md:flex`)

### User Impact

Users cannot reach Projects, Reports or Settings.

-->
