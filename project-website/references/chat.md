# The docs chat ("Ask the docs")

An optional assistant that answers questions about the project from its own documentation.

**Rule 1 — only if the key exists.** Build it only when `OPENROUTER_FREE_API_KEY` is set (non-blank)
in the environment. Check without printing the value:

```bash
[ -n "${OPENROUTER_FREE_API_KEY// }" ] && echo "chat: yes" || echo "chat: no"
```

If it is unset, do **not** add the chat and do not stub one; say in your report that it was skipped
and why. `scaffold_website.py --with-chat auto` (the default) applies exactly this rule;
`--with-chat yes` forces it in (the chat then stays hidden at runtime until the server has the key);
`--with-chat no` never adds it.

**Rule 2 — always `openrouter/free`.** The model id is the constant `CHAT_MODEL = "openrouter/free"`
in `src/lib/chat.ts`. It is not read from the environment, a config file, or a request. Do not add a
model picker, do not "upgrade" it to a named model, do not fall back to another provider. The
validator fails any other value, any `model` field in the request schema, and any client-side model.

## What it is

| Piece | File | Behaviour |
| - | - | - |
| Server route | `src/app/api/chat/route.ts` | `GET` → `{enabled, model}` (never the key). `POST` → 503 if the key is unset; otherwise validates the body, rate-limits, retrieves docs, streams OpenRouter's answer through |
| Helpers | `src/lib/chat.ts` | `CHAT_MODEL`, `chatEnabled()`, retrieval over the docs search, system prompt, limits, rate limiter |
| Widget | `src/components/site/chat-widget.tsx` | Floating "Ask the docs" button → side panel. Probes `GET /api/chat` and renders **nothing** unless `enabled: true` |
| Env doc | `website/.env.example` | `OPENROUTER_FREE_API_KEY=` with an empty value |

Flow: the widget posts the last ≤12 messages and the docs version being browsed → the route picks the
4 most relevant pages (title 3 / heading 2 / body 1 scoring over the version's search) → builds a system
prompt that confines answers to those pages → calls
`https://openrouter.ai/api/v1/chat/completions` with `model: "openrouter/free"`, `stream: true`,
`max_tokens: 800` → pipes the SSE stream to the browser, with the source pages in an `X-Chat-Sources`
header so the panel can link them.

## Guards (all enforced by `validate_website.py`)

- **Key is server-only.** Read from `process.env.OPENROUTER_FREE_API_KEY` in `lib/chat.ts`; never
  `NEXT_PUBLIC_*`; the widget contains no reference to it.
- **Off without the key.** Route answers 503; widget returns `null`.
- **Limits.** ≤12 messages, ≤2000 chars each, 64 KB body, 800 reply tokens, 20 requests / 10 min per
  client (in-memory per instance: a courtesy limit, not a security boundary), 60 s upstream timeout.
- **Grounded and untrusted-input aware.** The system prompt says "Answer ONLY from the documentation
  pages", to admit when the docs do not cover a question, and that user messages are untrusted.
- **No secrets in files.** `.env.example` holds an empty value; `.env.local` is git-ignored; the
  validator's secret scan knows the `sk-or-v1-` prefix and `OPENROUTER_FREE_API_KEY=<value>`.
- **Disclosure.** The panel states that answers can be wrong and that questions go to a third-party
  provider. Keep that text if you restyle it. No question or answer is logged by the route.

## Setting the key per host

The chat needs a **server runtime**. It works on Netlify (full server) and Docker; static targets
(Cloudflare static assets, Wasmer, GitHub Pages) have no `/api/chat`, so the widget stays hidden
there by design.

```bash
# local
cp website/.env.example website/.env.local        # then put the key in .env.local (git-ignored)
# Netlify: pass the value from the environment, not typed on the command line
netlify env:set OPENROUTER_FREE_API_KEY "$OPENROUTER_FREE_API_KEY"
netlify deploy --build --prod
# Docker
docker run --rm -p 3000:3000 -e OPENROUTER_FREE_API_KEY my-docs
```

Setting a secret on a hosting account is outward-facing: confirm with the user first. After the
deploy: `curl -s https://<site>/api/chat` → `{"enabled":true,"model":"openrouter/free"}`.

## Testing without a key

The mobile gate (`check-mobile.mjs`) drives the real widget against a **mocked** `/api/chat` with a
very long unbroken answer and question, so layout is proven without a key or network. It skips itself
when the widget is not installed. What it cannot prove is answer quality — that needs a real key:

```bash
OPENROUTER_FREE_API_KEY=... bun run dev     # in website/
curl -sN localhost:3000/api/chat -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"How do I install this?"}]}'
```

Report honestly which of the two you ran. A `429` from the free router means it is rate-limited; the
route maps it to "try again in a minute" and the widget shows that message.

## Known limits

- The free router may pick different models between requests; answer style varies and quality is not
  guaranteed. That is a property of `openrouter/free`, not something to engineer around.
- Retrieval is keyword search, not embeddings; a question using none of the docs' words falls back to
  the overview and getting-started pages.
- No conversation storage: history lives in the browser tab only.
