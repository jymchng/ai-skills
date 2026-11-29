@AGENTS.md

# CLAUDE.md

Claude-specific notes only; the rules are in `AGENTS.md` above and win if the two differ.

- Load `docs/mcp/*.md` on demand, one file per question. Do not read all ten to change one tool.
- A stray `console.log` in this project corrupts the stdio protocol stream. Use the injected
  logger (`deps.logger`); ESLint rejects `console` for the same reason.
- Before saying "done", run the gates in `AGENTS.md` and read each command's own exit code.
