//! The `/api/v1/users` route table.
//!
//! Mounted with `Router::merge` at the `/api/v1` level rather than nested, because these routes
//! include the collection path itself (`/users`, with no trailing segment). `nest` is the right
//! tool for a prefix whose own root is not a route; `merge` keeps the paths visible in one place
//! and removes any question about whether `/api/v1/users` and `/api/v1/users/` are the same URL.
//!
//! | Route | Handler | Requirement |
//! |-------|---------|-------------|
//! | `GET /api/v1/users` | [`handlers::list`] | `admin` |
//! | `POST /api/v1/users` | [`handlers::create`] | `admin` |
//! | `GET /api/v1/users/{id}` | [`handlers::get`] | self or `admin` |
//! | `PATCH /api/v1/users/{id}` | [`handlers::update`] | self or `admin`, field by field |
//! | `DELETE /api/v1/users/{id}` | [`handlers::delete`] | self or `admin`, unless it removes the last active administrator |
//!
//! The requirement is deliberately *not* a layer or an extractor here: `GET /users` needs a
//! different rule from `GET /users/{id}`, and the `PATCH` rule depends on the body as well as on
//! the caller. Authentication is still an extractor ([`crate::modules::auth::AuthUser`]), so an
//! unauthenticated request is rejected before a handler runs; authorisation, which needs to know
//! *what* is being touched, happens where that is known — in
//! [`crate::modules::users::UsersService`].

use axum::{
    Router,
    routing::{get, patch, post},
};

use crate::state::AppState;

use super::handlers;

/// Account endpoints.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/users", get(handlers::list).post(handlers::create))
        .route(
            "/users/{id}",
            get(handlers::get)
                .patch(handlers::update)
                .delete(handlers::delete),
        )
}
