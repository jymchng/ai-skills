//! Cross-cutting request handling, and the order it runs in.
//!
//! Axum applies `.layer()` calls inside-out: the layer applied last is the outermost and sees a
//! request first. [`crate::http::router::build`] applies them from the innermost outwards, so the
//! effective per-request order — outermost first — is:
//!
//! | # | Layer | Why it sits here |
//! |---|---|---|
//! | 1 | [`request_id`] | Runs before anything that logs, so every later line and the response itself carry the same identifier. |
//! | 2 | `CatchPanicLayer` | Turns a handler panic into a problem document. Outside [`trace`] so the 500 is still counted; inside [`request_id`] so the log line has an identifier. |
//! | 3 | [`trace`] | One span and one metrics sample per request, including the ones that never reach a handler. |
//! | 4 | `CompressionLayer` | Compresses the final body, problem documents included. |
//! | 5 | [`cors`] | Answers preflight without a handler, and attaches CORS headers to error responses so a browser can read them. |
//! | 6 | [`body_limit`] | Rejects an oversized body from its declared length, before a byte is read. |
//! | 7 | `RequestBodyLimitLayer` | Backstop for a missing or dishonest declared length: counts bytes as they stream. |
//! | 8 | [`timeout`] | Bounds everything inside it, including time spent reading the body. |
//! | 9 | [`rate_limit`] | Mounted on `/api/v1` only, so probes and scrapes are never throttled, and after the cheap rejections above so a flood of invalid requests does not consume budget for valid ones. |
//!
//! Three rules keep that table from drifting:
//!
//! - **Cheap rejections come before expensive ones.** A declared length is checked before the
//!   body is read; the body is read inside the time budget; the rate limiter is the last gate
//!   before a handler.
//! - **Everything that can fail produces a problem document.** The only exception is
//!   `RequestBodyLimitLayer`, whose 413 has an empty body; [`body_limit`] catches the honest
//!   case first so that backstop is rare.
//! - **Request correlation is established first and never re-derived.** Every layer below
//!   [`request_id`] reads the identifier from the request extensions rather than parsing the
//!   header again.

pub mod body_limit;
pub mod cors;
pub mod rate_limit;
pub mod request_id;
pub mod timeout;
pub mod trace;
