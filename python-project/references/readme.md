# README: emulate lauren-framework

The model is `lauren-framework`'s `README.md`. Find it at `../lauren-framework/README.md` next to the
project, else `https://github.com/lauren-framework/lauren-framework/blob/main/README.md`, else the
user's `--readme-from`. **Read it before writing**; do not work from this summary alone.

## Anatomy, in order

1. **Header block.** Centred logo (`<p align="center"><img … width=40%>`), italic `<h1>` with the
   project name, one `<em>` tagline stating what it is and what makes it different.
2. **Badge row.** Tests, Lint, CodeQL, coverage, package version, Python versions, downloads,
   licence, ruff, the type checker actually used, prek, discussions, stars.
3. **Links block.** Documentation, (docs MCP server if one exists), Source Code, between `---` rules.
4. **For AI Agents & Coding Assistants.** A table: `llms.txt`, `llms-full.txt`, `AGENTS.md`,
   `CLAUDE.md`, `skills/`, each with a one-line description and an absolute GitHub URL.
5. **Thesis.** One paragraph, then a bulleted list of the 4–6 principles, each with a bold lead.
6. **Features.** Bulleted, bold lead per item, each verifiable in the code.
7. **Requirements**, **Installation** (pip and uv forms), **Quick start** (a complete runnable block).
8. **One section per major capability**, each with a short example.
9. **Optional dependencies**, **Companion packages**, **Deployment** where they exist.
10. **Contributing** (point at `CONTRIBUTING.md` and the single gate command) and **License**.

## Adapt, do not copy

- Replace every name, URL, badge and number. A `lauren` string left in another project is a defect.
- Use the project's own type checker for the badge (`ty`, mypy, …), not the model's.
- Drop a badge or section whose target does not exist yet (no Codecov upload, nothing on PyPI, no
  docs site, no MCP server). A dead badge is worse than none.
- Logo: use the project's own asset; if it has none, omit the logo block rather than borrow lauren's
  unless the project belongs to the same family and the user said to share it.
- Keep it proportionate: a small library needs the shape, not 800 lines.

## Honesty checks (run them)

1. Every fenced `python` block in the README executes, or is explicitly marked as illustrative.
2. Every relative and absolute link in the AI-agents table resolves to a file that exists.
3. The session table, version and Python floor match `noxfile.py` and `pyproject.toml`.
4. `grep -ni lauren README.md` finds nothing unless the project is part of that family.
