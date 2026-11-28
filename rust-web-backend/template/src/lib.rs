//! {{description}}
//!
//! A production-shaped Rust web backend: Axum on Tokio, SQLx against PostgreSQL, typed and
//! validated configuration, RFC 9457 error responses, structured logging with request
//! correlation, and a graceful shutdown that actually drains.
//!
//! # Layout
//!
//! - [`bootstrap`] — the startup order: logging, pool, migrations, state, router.
//! - [`config`] — one typed settings tree, merged from files and the environment.
//! - [`database`] — pool construction, migrations and the readiness probe.
//! - [`errors`] — [`ApplicationError`] and its problem-document rendering.
//! - [`http`] — routing, middleware, extractors and operational endpoints.
//! - [`modules`] — feature modules: `auth` (the security-critical one) and `users` (the worked
//!   example every new module should copy).
//! - [`observability`] — logging, metrics and request correlation.
//! - [`state`] — the value handlers receive.
//!
//! # Example
//!
//! ```no_run
//! use std::sync::Arc;
//! use {{crate_name}}::{bootstrap::{build_application, shutdown_signal}, config::Settings};
//!
//! # async fn run() -> Result<(), {{crate_name}}::errors::ApplicationError> {
//! let settings = Settings::load()?;
//! let address = settings.socket_addr();
//! let application = build_application(settings).await?;
//! let listener = tokio::net::TcpListener::bind(address).await?;
//! application.serve(listener, shutdown_signal()).await?;
//! # Ok(())
//! # }
//! ```

// Panicking in a request path is a failure mode this crate treats as a bug, not an
// error-handling strategy. Tests are exempt because `unwrap` in a test is an assertion.
#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]
#![deny(missing_docs)]

pub mod bootstrap;
pub mod config;
pub mod database;
pub mod errors;
pub mod http;
pub mod modules;
pub mod observability;
pub mod state;

pub use bootstrap::{Application, build_application};
pub use config::Settings;
pub use errors::ApplicationError;
pub use state::AppState;
