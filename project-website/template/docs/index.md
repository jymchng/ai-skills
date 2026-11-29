# {{project_name}} documentation

{{description}}

This is the documentation for **{{project_name}} {{version}}**. Every page is
version-tagged in the website and can be copied as raw markdown, so a pasted
snippet always names the release it describes.

## Where to go

- [Getting started](getting-started.md) — install {{project_name}} and run the first example.
- [API reference](api-reference.md) — every public name, with its signature.
- [Changelog](changelog.md) — what changed in each release.

## For agents

The same pages are served as raw markdown at `/api/docs/<version>/<page>.md`,
as one bundle at `/api/docs/<version>/bundle.md`, and through the MCP endpoint
at `/api/mcp`. See `/llms.txt` for the machine-readable index.
