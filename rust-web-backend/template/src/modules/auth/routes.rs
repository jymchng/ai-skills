//! The `/api/v1/auth` route table.
//!
//! Mounted by [`crate::http::router`] under `/api/v1/auth`, so the paths below are relative. Only
//! `me` is authenticated; the other four are the endpoints a caller uses *before* it has a
//! token, which is why authentication is an extractor rather than a layer: a layer would have to
//! carve out exceptions.

use axum::{
    Router,
    routing::{get, post},
};

use crate::state::AppState;

use super::handlers;

/// Authentication endpoints.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/register", post(handlers::register))
        .route("/login", post(handlers::login))
        .route("/refresh", post(handlers::refresh))
        .route("/logout", post(handlers::logout))
        .route("/me", get(handlers::me))
}
