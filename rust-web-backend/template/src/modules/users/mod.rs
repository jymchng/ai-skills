//! The users module: the worked example of how a feature module is layered.
//!
//! | File | Owns |
//! |------|------|
//! | `routes.rs` | the URL table and the authorization requirement of each route |
//! | `handlers.rs` | extraction, status codes and response shaping — no decisions |
//! | `service.rs` | authorization rules, transaction boundaries, password hashing |
//! | `repository.rs` | SQL, expressed as runtime `sqlx::query_as`/`query` calls |
//! | `models.rs` | the persisted shape and the patch the repository applies |
//! | `dto.rs` | wire types: request bodies with validation, responses with no secrets |
//! | `errors.rs` | this module's [`ApplicationError`](crate::errors::ApplicationError) values, so one rule gives one document |
//!
//! A handler never sees a row and a repository never sees a [`Principal`](crate::modules::auth::Principal):
//! the row type (`UserRecord`) has no field for a password hash, so a read path here cannot leak
//! one even if a projection is forgotten, and the authorization decisions live where the data
//! they depend on is readable, in `service.rs`.
//!
//! # Authorization, per route
//!
//! | Route | Who |
//! |-------|-----|
//! | `GET /api/v1/users` | `admin` only — the list exposes every account |
//! | `POST /api/v1/users` | `admin` only — creating an account with an explicit role is administrative |
//! | `GET /api/v1/users/{id}` | the account itself, or `admin` |
//! | `PATCH /api/v1/users/{id}` | the account itself, or `admin`; only `admin` may send `role` or `is_active`, and only the owner may send `password` |
//! | `DELETE /api/v1/users/{id}` | the account itself, or `admin`, unless it would remove the last active administrator |
//!
//! The rules are stated once, as functions in `service.rs`, and asserted there with unit tests
//! that need no database: an authorization rule that is only exercised through SQL is a rule
//! that is only tested when a database happens to be running.
//!
//! # This module and [`crate::modules::auth`]
//!
//! Both write the `users` table. There is one table and one owner of its shape (the migration),
//! so the alternative — a second table per module — would be duplication, not decoupling. What
//! is *not* shared is the perspective: authentication reads the hash and the active flag to
//! decide whether a login may proceed, while this module reads the profile columns and never
//! selects the hash at all. The two pieces of behaviour it does reuse — how an email is
//! normalised and how a password is hashed — are exported from `auth` precisely so that there is
//! one definition of each rather than a second that drifts.

mod dto;
mod errors;
mod handlers;
mod models;
mod repository;
mod routes;
mod service;

pub use dto::{CreateUserRequest, UpdateUserRequest, UserResponse};
pub use handlers::{create, delete, get, list, update};
pub use models::{UserChanges, UserRecord};
pub use routes::routes;
pub use service::UsersService;
