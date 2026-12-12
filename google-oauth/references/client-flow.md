# The browser flow

`templates/client/session.ts` is the reference implementation. It is deliberately pure: every
sentence the user can see and every URL the app navigates to is a function with no DOM and no
`fetch` of its own, so it can be tested and reused under any framework.

## Reading the callback

The service redirects to `<app>?auth_code=…` or `<app>?auth_error=<reason>`, keeping every other
query parameter (a deep link such as `?surface=workspace` must survive).

- Read the code, **strip it from the URL immediately** (`history.replaceState` in the hook), and
  then exchange it. A code left in the address bar is a credential.
- If an `auth_error` is present, show its sentence and exchange nothing.
- If both are present, the **error wins**: a code beside an error is stale or unusable, and
  guessing otherwise turns a clear refusal into "this sign-in expired".
- An empty `auth_code=` counts as absent; POSTing an empty string is not a code.

## Exchanging it

`POST /auth/session` with `{code}`. Three outcomes, and the distinction is what the user sees:

| Outcome | When | What to show |
| - | - | - |
| session | 2xx with a token | Signed in |
| invalid | `400 code_invalid` | "That sign-in has already been used or has expired. Start again." |
| failed | network error, other status, malformed body | "The app could not reach the account service." |

Only `code_invalid` gets its own sentence: the 60 seconds ran out or the code was already
redeemed, and pressing the button again is the fix. Anything else is the service failing, which
the user cannot fix and must not be told they caused.

## Verifying a stored token

A stored token is "what this browser remembers", not "who is signed in". `/auth/me` is the only
authority.

| Outcome | Meaning | Action |
| - | - | - |
| valid | The service confirms the user | Keep signed in; refresh name/picture/email from the response |
| revoked | 401 | Forget the session |
| failed | Network error or a bad body | **Do not** report signed-in or signed-out; keep the stored session and retry |

Reporting `failed` as signed-in keeps a revoked session looking live. Reporting it as `revoked`
signs people out whenever the network blinks. Neither is acceptable; "could not tell" is its own
state.

## Storage that degrades

`localStorage` throws on access in some privacy modes and on write when the quota is full. A
failed read is "this browser will not tell me", not "no session". The template therefore keeps an
in-memory copy and falls back to it **only** when the store itself refused, so a session survives
the page's own lifetime on a browser that cannot store anything, while a store that is merely
empty still reads as empty.

## Sign-out

Forget the local session first, then `POST /auth/logout`. The call always resolves: a sign-out
that failed because the network was down must not look like a sign-out that did not happen. The
token is expired server-side regardless.

## The navigation

Sign-in is a full-page navigation to `<auth>/auth/google/start?redirect=<app origin>`. Build the
return address from `location.origin` plus the current deep link, and encode it. The service
rejects a target that is not on its allowlist, with a sentence that says so.

Call it from a click handler, synchronously: a popup-based provider blocks a window opened after
an `await`, because the user gesture is gone.

## Fitting an existing hook

If the app already has a `useAuth` hook, keep its state machine and replace its body with these
rules rather than adding a second source of truth. The hook owns lifetimes and transitions; the
pure module owns the rules.
