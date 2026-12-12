# Bootstrap — a healthy foundation

Create or configure the project from the user's constraints (the default assumption is a
modern React app). Do not begin page work until the foundation is demonstrably healthy.

## Prove

- The project builds: a production build succeeds.
- Type checking passes.
- Linting and formatting run.
- The dev server starts and serves the root route.
- Styling works (Tailwind/CSS pipeline configured, a themed element renders).
- The chosen UI primitive library is configured, if any.
- The data layer's provider is installed and configured when the profile includes it.

Record the exact commands and their results. `rw.py` cannot run your toolchain; the gate
checks that you documented what was run and that the application footprint is intentional.

## Output

`10-bootstrap/bootstrap-report.md` with commands, results and any deviation from the
constraints. Then `rw.py gate bootstrap`.

## Failure modes

- Scaffolding, then discovering the build fails three phases later.
- Starting with the target stack but silently swapping a core dependency. Change with a
  recorded reason or not at all.
