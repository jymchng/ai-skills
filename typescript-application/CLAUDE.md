@AGENTS.md

# CLAUDE.md

Claude-specific notes for this skill. The rules live in `AGENTS.md` (imported above) and
win if the two ever disagree.

## Load only what the stage needs

`SKILL.md` is the manual. Its reference index says which `references/*.md` file serves
which decision; each is a standalone topic. Reading all sixteen to change one config wastes
the context the change needs.

## Before you answer "done"

1. `python3 -m unittest discover -s tests -v` runs and exits 0.
2. If a template changed, you validated it from a clean copy and read each gate's own exit
   code — not a piped summary.
3. If `SKILL.md` changed, `name` still equals the directory name and `description` is
   under 1024 characters and still says when to use the skill.
4. If a reference states a version, flag or config field, you confirmed it against current
   official documentation or the registry, and the date is in the file.

## Traps that cost time

- Template `node_modules` can be a symlink or leftover from a validation run. Check
  `git status` for `node_modules`, `dist`, `coverage` and `.wrangler` before committing;
  they must never be staged.
- Validating inside the checked-in template dirties it. Copy first.
- A Postgres container left running from a previous validation will occupy its port;
  name containers uniquely and remove them with `docker rm -f -v`.
- Wasmer and Cloudflare CLIs may be logged in on the developer's machine. Validation is
  `--help`, `wrangler types`, `wrangler deploy --dry-run` and local runs only.
