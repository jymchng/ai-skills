//! HTTP surface: routing, middleware, extractors and responses.
//!
//! The router is assembled here and mounted by `bootstrap`, so handlers never see a socket and
//! tests never need one.

pub mod health;
pub mod router;

pub use router::build;
