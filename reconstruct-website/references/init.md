# Init — set the reconstruction contract

`init` decides everything that follows. It is a conversation, not a form: if the reference
URL, target directory, scope, or a material policy is missing or ambiguous, ask one focused
question and wait. Do not guess a route list or invent constraints.

## Collect

- Reference URL and target directory.
- Intent: what the reconstruction is for; what "faithful" means for this project.
- Constraints: stack, conventions, exclusions, and the project's own `AGENTS.md`/`CLAUDE.md`.
- Route scope: included and excluded patterns, with a reason for each exclusion.
- Authentication: is there auth UI, and is a test account available?
- Static or dynamic reference; whether API behaviour is reproduced or mocked.
- Allowed domains; how live, personalised or randomised content is represented.
- Accepted fidelity exceptions, in the user's words.
- Files that are not the reference (assets that may not be copied, trademarks, copy).

Never put credentials, tokens or cookies in these fields.

## Output

`01-init/initial-state.md` and `01-init/constraints.md`, both marked `DONE`, quoting the
reference URL and target directory verbatim. Then:

```bash
python3 <skill>/scripts/rw.py gate init
```

The gate requires the documents to be substantive and to name the recorded URL and target
directory, and it refuses if application files changed since `init` (the guard). That guard is
why research must write only under `artifacts/reconstruct-website/`: running the existing
project's build or tests may touch tracked files — `rw.py allow '<glob>' '<reason>'` when it
does, rather than editing application code.

## Failure modes

- Starting to scaffold "while research runs" — blocked by the guard and by every gate.
- Recording a desired-route list as if it were the discovered inventory. The route inventory is
  produced in `recon` from observation; a wish-list is not evidence.
- A reference that is unreachable. Do not proceed into research pretending to observe it; say
  so and let the profile/gate handle the unavailable surface.
