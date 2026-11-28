//! Database connection management, migrations and health probing.
//!
//! Two responsibilities that belong together because they share the pool:
//!
//! - [`pool`] builds the connection pool from configuration and applies the migrations embedded in
//!   the binary at compile time (`sqlx::migrate!("./migrations")`), so a deployed artefact carries
//!   the schema it expects.
//! - [`health`] answers "can this process serve a request that needs the database right now" — a
//!   readiness question, never a liveness one.
//!
//! # The schema lives in `migrations/`
//!
//! `migrations/0001_initial_schema.sql` is the authority for what the code may assume, and
//! `migrations/0002_add_users_last_login_at.sql` is the worked example of the only kind of change
//! that can be applied while the previous version of the code is still serving traffic: an additive
//! one. The modules repeat the subset of the schema they use so they can be read on their own; this
//! directory is what makes those repetitions true, and a mismatch between them is a bug in the
//! migration or in the repetition, never a question of which one wins.
//!
//! Nothing here reads the environment. Both a pool and a migration run take explicit configuration,
//! so a test can point them at any database without touching process state.

pub mod health;
pub mod pool;

pub use pool::{connect, migrate};
