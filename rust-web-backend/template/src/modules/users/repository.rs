//! SQL for the `users` table, and nothing else.
//!
//! Every function takes `&mut PgConnection`, which is the signature that composes: a pooled
//! connection derefs to it, and so does the connection inside a transaction, so the service
//! decides whether a statement is part of a larger transaction and this module does not have to
//! care.
//!
//! All queries are runtime `sqlx::query_as`/`sqlx::query` calls. There are no `query!` macros and
//! no `.sqlx` cache, so `cargo build` and `cargo test --no-run` never need a database. The cost is
//! that a typo in a column name is a runtime error rather than a compile error; the mitigation is
//! that there are seven queries in one file, and the schema they assume is stated here.
//!
//! # The schema these queries assume
//!
//! ```sql
//! CREATE TABLE users (
//!     id            UUID PRIMARY KEY,
//!     email         TEXT NOT NULL UNIQUE,           -- stored lowercased
//!     password_hash TEXT NOT NULL,
//!     display_name  TEXT NOT NULL,
//!     role          TEXT NOT NULL CHECK (role IN ('user', 'admin')),
//!     is_active     BOOLEAN NOT NULL DEFAULT TRUE,
//!     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
//!     updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
//! );
//!
//! CREATE INDEX users_created_at_idx ON users (created_at DESC, id DESC);
//! CREATE INDEX users_active_admin_idx ON users (role) WHERE role = 'admin' AND is_active;
//! ```
//!
//! The migration in `migrations/` is the authority; the block above is repeated so this file can
//! be read on its own, and so the list ordering below has an index to match. Columns this module
//! does not read are omitted on purpose — `users.last_login_at`, added by
//! `0002_add_users_last_login_at.sql`, is written by the login path and never selected here.
//!
//! No query here selects `password_hash`. The one place a hash appears is a parameter of
//! [`insert`] and [`update`]: it goes in, never out.

use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

use crate::errors::ApplicationError;

use super::{
    errors,
    models::{UserChanges, UserRecord},
};

/// Reads one account by id.
pub async fn find_by_id(
    connection: &mut PgConnection,
    id: Uuid,
) -> Result<Option<UserRecord>, ApplicationError> {
    sqlx::query_as::<_, UserRecord>(
        "SELECT id, email, display_name, role, is_active, created_at, updated_at\n         FROM users WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Reads one account by id and locks its row until the transaction ends.
///
/// The service uses this for the two rules that are decided from current state — "would this
/// change remove the last active administrator?" and the patch it then writes — so the answer
/// cannot be invalidated between reading it and acting on it.
pub async fn lock_by_id(
    connection: &mut PgConnection,
    id: Uuid,
) -> Result<Option<UserRecord>, ApplicationError> {
    sqlx::query_as::<_, UserRecord>(
        "SELECT id, email, display_name, role, is_active, created_at, updated_at\n         FROM users WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Counts every account.
///
/// Separate from [`list`] rather than a window function, deliberately: a window function returns
/// the total attached to each row, which means an empty page has no row to carry it and the
/// caller has to special-case zero. Two statements are duller and correct. They are not run in
/// one snapshot, so a row inserted between them can make `total` disagree with the page by one —
/// for offset pagination over a table being appended to, that is a documented trade-off rather
/// than a bug (see `references/database.md`).
pub async fn count(connection: &mut PgConnection) -> Result<u64, ApplicationError> {
    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM users")
        .fetch_one(connection)
        .await
        .map_err(ApplicationError::from)?;

    Ok(u64::try_from(total).unwrap_or_default())
}

/// Lists one page of accounts, newest first.
///
/// The order is `(created_at DESC, id DESC)`: `created_at` alone is not unique, so two accounts
/// created in the same millisecond could otherwise swap places between pages and a client walking
/// the list would see one of them twice and the other never.
pub async fn list(
    connection: &mut PgConnection,
    limit: i64,
    offset: i64,
) -> Result<Vec<UserRecord>, ApplicationError> {
    sqlx::query_as::<_, UserRecord>(
        "SELECT id, email, display_name, role, is_active, created_at, updated_at\n         FROM users\n         ORDER BY created_at DESC, id DESC\n         LIMIT $1 OFFSET $2",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Inserts an account and returns the stored row.
///
/// `email` must already be lowercased and `password_hash` must already be hashed: this layer
/// stores what it is given, so that "how an email is normalised" and "how a password is hashed"
/// have exactly one definition each, in the service and the authentication module.
pub async fn insert(
    connection: &mut PgConnection,
    id: Uuid,
    email: &str,
    password_hash: &str,
    display_name: &str,
    role: &str,
    is_active: bool,
) -> Result<UserRecord, ApplicationError> {
    sqlx::query_as::<_, UserRecord>(
        "INSERT INTO users (id, email, password_hash, display_name, role, is_active)\n         VALUES ($1, $2, $3, $4, $5, $6)\n         RETURNING id, email, display_name, role, is_active, created_at, updated_at",
    )
    .bind(id)
    .bind(email)
    .bind(password_hash)
    .bind(display_name)
    .bind(role)
    .bind(is_active)
    .fetch_one(connection)
    .await
    .map_err(errors::map_write_error)
}

/// Applies a patch and returns the stored row, or `None` if the account is gone.
///
/// `COALESCE($n, column)` is what makes one statement serve every combination of changed fields:
/// a bound `NULL` leaves the column alone. Building the `SET` clause dynamically would work too,
/// and would put a string-concatenation surface in the one place that must never have one.
///
/// The caller must not pass an empty patch (it would update `updated_at` and nothing else); the
/// wire type refuses one, and [`UserChanges::is_empty`] exists for callers that are not HTTP.
pub async fn update(
    connection: &mut PgConnection,
    id: Uuid,
    changes: &UserChanges,
) -> Result<Option<UserRecord>, ApplicationError> {
    sqlx::query_as::<_, UserRecord>(
        "UPDATE users SET\n             email = COALESCE($2, email),\n             display_name = COALESCE($3, display_name),\n             password_hash = COALESCE($4, password_hash),\n             role = COALESCE($5, role),\n             is_active = COALESCE($6, is_active),\n             updated_at = now()\n         WHERE id = $1\n         RETURNING id, email, display_name, role, is_active, created_at, updated_at",
    )
    .bind(id)
    .bind(changes.email.as_deref())
    .bind(changes.display_name.as_deref())
    .bind(changes.password_hash.as_deref())
    .bind(changes.role.as_deref())
    .bind(changes.is_active)
    .fetch_optional(connection)
    .await
    .map_err(errors::map_write_error)
}

/// Deletes an account, reporting whether a row was removed.
///
/// The refresh tokens of a deleted account disappear with it: `refresh_tokens.user_id` is
/// `ON DELETE CASCADE`, so deleting the row is a complete logout rather than a dangling family.
pub async fn delete(connection: &mut PgConnection, id: Uuid) -> Result<bool, ApplicationError> {
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(id)
        .execute(connection)
        .await
        .map(|result| result.rows_affected() == 1)
        .map_err(errors::map_write_error)
}

/// Counts the accounts that can still administer the deployment.
///
/// Read inside the same transaction as the write it guards, so two simultaneous demotions of the
/// last two administrators cannot both see "two" and both proceed.
pub async fn count_active_admins(connection: &mut PgConnection) -> Result<i64, ApplicationError> {
    sqlx::query_scalar("SELECT count(*) FROM users WHERE role = 'admin' AND is_active")
        .fetch_one(connection)
        .await
        .map_err(ApplicationError::from)
}
