# project-website

An agent skill that builds, validates and deploys a documentation website for **any** software
project. Version-tagged docs, copy-as-markdown on every page, an MCP server and `llms.txt` for coding
agents, a mobile gate that fails the build on overflow, and deploys to Netlify, Cloudflare Workers
and Wasmer Edge through their own CLIs.

Every site gets footer pages (/terms-of-service, /privacy-policy, /info, /contact with a form), complete Open
Graph/Twitter metadata, a placeholder logo, `DEPLOYMENT.md` and `CHANGELOG.md`
([`references/legal-and-seo.md`](references/legal-and-seo.md)).

The optional docs chat (`template-chat/`) is added only when `OPENROUTER_FREE_API_KEY` is set and always
uses `openrouter/free`.

Start with [`SKILL.md`](SKILL.md). Details: [`references/website-standard.md`](references/website-standard.md),
[`references/deployment.md`](references/deployment.md), [`references/mobile.md`](references/mobile.md), [`references/chat.md`](references/chat.md).

```bash
python3 scripts/scaffold_website.py ../my-project --project-name my-project \
  --description "One sentence." --contact-email you@example.com --install-command "pip install my-project" --language python
python3 scripts/validate_website.py ../my-project --verbose
python3 -m pytest tests -q
```

The template (`template/`) is a working Next.js app, built and mobile-gated before every change to it.
