# Prompts

Prompts are reusable, user-invoked templates (a slash command in most hosts). Registered in
`src/server/prompts/index.ts`.

## `summarize_notes`

Asks the model to summarise the stored notes.

| Argument | Type                     | Required | Meaning                              |
| -------- | ------------------------ | -------- | ------------------------------------ |
| `tag`    | string (a valid tag)     | no       | Only include notes carrying this tag |
| `style`  | `bullets` or `paragraph` | no       | Output shape; defaults to bullets    |

It loads up to 20 matching notes and returns one `user` message that contains the
instruction and the notes. With no matching notes the body reads `(no notes match)`.

### Prompt-injection posture

Note bodies are written by anyone able to call `create_note`, so they are untrusted. The
prompt wraps them in `<notes>` markers and tells the model they are data and that it must
not follow instructions found inside them. That reduces, but does not remove, the risk
that a hostile note steers the model. Treat any prompt that embeds user or third-party
content the same way, and do not give the resulting conversation more privilege than the
author of that content has.
