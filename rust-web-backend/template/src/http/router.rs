//! Route table assembly.
//!
//! One place decides what is mounted and in what order. Feature modules export a `routes()`
//! function returning their own [`Router`]; this file composes them, so "which endpoints exist"
//! is answerable by reading a single screen.
//!
//! Current surface:
//!
//! | Path | Auth | Purpose |
//! |---|---|---|
//! | `GET /health/live` | none | liveness probe |
//! | `GET /health/ready` | none | readiness probe |
//! | `GET /metrics` | none | Prometheus exposition (restrict at the network layer) |

use axum::{Router, routing::get};

use crate::{http::health, state::AppState};

/// Builds the application router with state attached.
pub fn build(state: &AppState) -> Router {
    Router::new()
        .route("/health/live", get(health::live))
        .route("/health/ready", get(health::ready))
        .route("/metrics", get(health::metrics))
        .with_state(state.clone())
}
