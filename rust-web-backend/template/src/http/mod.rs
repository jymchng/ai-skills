//! HTTP surface: routing, middleware, extractors and responses.
//!
//! The router is assembled here and mounted by `bootstrap`, so handlers never see a socket and
//! tests never need one. Each submodule owns one concern:
//!
//! - [`router`] — the route table, and the only place layers are applied.
//! - [`middleware`] — cross-cutting request handling, with its ordering documented.
//! - [`extractors`] — turning a request into typed, validated input.
//! - [`responses`] — turning handler output into a response with the right status and headers.
//! - [`health`] — liveness, readiness and metrics, deliberately outside `/api/v1`.

pub mod extractors;
pub mod health;
pub mod middleware;
pub mod responses;
pub mod router;

pub use router::build;
