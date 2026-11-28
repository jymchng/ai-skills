//! Persistence for accounts and refresh tokens.
//!
//! Every function takes `&mut PgConnection`, which is the one signature that composes: a caller
//! can pass a pooled connection ([`sqlx::pool::PoolConnection`] derefs to it) or the connection
//! inside a transaction (`&mut *transaction`). Queries are runtime `sqlx::query_as` calls, so a
//! build never needs a database.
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
//!     updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
//!     last_login_at TIMESTAMPTZ                     -- added in 0002
//! );
//!
//! CREATE TABLE refresh_tokens (
//!     id          UUID PRIMARY KEY,                  -- the token's `jti`
//!     user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
//!     family_id   UUID NOT NULL,                     -- rotation chain
//!     issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
//!     expires_at  TIMESTAMPTZ NOT NULL,
//!     revoked_at  TIMESTAMPTZ,
//!     replaced_by UUID REFERENCES refresh_tokens (id) ON DELETE SET NULL
//! );
//!
//! CREATE INDEX refresh_tokens_live_family_idx ON refresh_tokens (family_id) WHERE revoked_at IS NULL;
//! ```
//!
//! `migrations/0001_initial_schema.sql` and `0002_add_users_last_login_at.sql` are the authority;
//! the block above exists so this module can be read without opening another file.

use sqlx::{FromRow, PgConnection};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::errors::ApplicationError;

use super::role::Role;

/// One account, as stored.
///
/// `Debug` prints the hash, which is why nothing logs this type: it is `pub` for the service
/// layer, not for a `tracing::info!`. The public projection is
/// [`super::dto::UserResponse`].
#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    /// Account id.
    pub id: Uuid,
    /// Stored email, always lowercased.
    pub email: String,
    /// Argon2id hash; never leaves the process.
    pub password_hash: String,
    /// Name to show in the UI.
    pub display_name: String,
    /// `user` or `admin`, parsed with [`Role::parse`].
    pub role: String,
    /// Whether the account may authenticate.
    pub is_active: bool,
    /// Creation time.
    pub created_at: OffsetDateTime,
}

/// One refresh token's state.
#[derive(Debug, Clone, FromRow)]
pub struct RefreshTokenRow {
    /// The token's `jti`.
    pub id: Uuid,
    /// Account it belongs to.
    pub user_id: Uuid,
    /// Rotation chain; revoking the family revokes every token derived from one login.
    pub family_id: Uuid,
    /// When it becomes invalid, mirrored in the token's `exp`.
    pub expires_at: OffsetDateTime,
    /// Set when it has been rotated or explicitly revoked.
    pub revoked_at: Option<OffsetDateTime>,
    /// The token that replaced it, if it was rotated.
    pub replaced_by: Option<Uuid>,
}

/// Inserts an account and returns the stored row.
///
/// A unique violation on `email` is reported as `409` rather than `500`: the caller can fix it by
/// logging in instead of registering.
pub async fn insert_user(
    connection: &mut PgConnection,
    email: &str,
    password_hash: &str,
    display_name: &str,
    role: Role,
) -> Result<UserRow, ApplicationError> {
    let result = sqlx::query_as::<_, UserRow>(
        "INSERT INTO users (id, email, password_hash, display_name, role)\n         VALUES ($1, $2, $3, $4, $5)\n         RETURNING id, email, password_hash, display_name, role, is_active, created_at",
    )
    .bind(Uuid::new_v4())
    .bind(email)
    .bind(password_hash)
    .bind(display_name)
    .bind(role.as_str())
    .fetch_one(connection)
    .await;

    match result {
        Ok(row) => Ok(row),
        Err(sqlx::Error::Database(database_error)) if database_error.is_unique_violation() => {
            Err(ApplicationError::Conflict {
                detail: "An account with this email already exists.".to_owned(),
            })
        },
        Err(error) => Err(ApplicationError::from(error)),
    }
}

/// Looks an account up by email, which must already be lowercased.
pub async fn find_user_by_email(
    connection: &mut PgConnection,
    email: &str,
) -> Result<Option<UserRow>, ApplicationError> {
    sqlx::query_as::<_, UserRow>(
        "SELECT id, email, password_hash, display_name, role, is_active, created_at\n         FROM users WHERE email = $1",
    )
    .bind(email)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Looks an account up by id.
pub async fn find_user_by_id(
    connection: &mut PgConnection,
    id: Uuid,
) -> Result<Option<UserRow>, ApplicationError> {
    sqlx::query_as::<_, UserRow>(
        "SELECT id, email, password_hash, display_name, role, is_active, created_at\n         FROM users WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Records a refresh token so it can be recognised, and later revoked.
pub async fn insert_refresh_token(
    connection: &mut PgConnection,
    id: Uuid,
    user_id: Uuid,
    family_id: Uuid,
    issued_at: OffsetDateTime,
    expires_at: OffsetDateTime,
) -> Result<(), ApplicationError> {
    sqlx::query(
        "INSERT INTO refresh_tokens (id, user_id, family_id, issued_at, expires_at)\n         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(user_id)
    .bind(family_id)
    .bind(issued_at)
    .bind(expires_at)
    .execute(connection)
    .await
    .map(|_| ())
    .map_err(ApplicationError::from)
}

/// Reads a refresh token's state without locking.
pub async fn find_refresh_token(
    connection: &mut PgConnection,
    id: Uuid,
) -> Result<Option<RefreshTokenRow>, ApplicationError> {
    sqlx::query_as::<_, RefreshTokenRow>(
        "SELECT id, user_id, family_id, expires_at, revoked_at, replaced_by\n         FROM refresh_tokens WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Reads a refresh token's state with `FOR UPDATE`.
///
/// Rotation is a read-modify-write on one row: without the lock, two simultaneous refreshes of
/// the same token could both see it unrevoked and both succeed, turning one login into two live
/// tokens. The lock makes the second one wait and then see the revocation.
pub async fn lock_refresh_token(
    connection: &mut PgConnection,
    id: Uuid,
) -> Result<Option<RefreshTokenRow>, ApplicationError> {
    sqlx::query_as::<_, RefreshTokenRow>(
        "SELECT id, user_id, family_id, expires_at, revoked_at, replaced_by\n         FROM refresh_tokens WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(connection)
    .await
    .map_err(ApplicationError::from)
}

/// Marks one token revoked, optionally naming its replacement.
pub async fn revoke_refresh_token(
    connection: &mut PgConnection,
    id: Uuid,
    replaced_by: Option<Uuid>,
) -> Result<(), ApplicationError> {
    sqlx::query(
        "UPDATE refresh_tokens\n         SET revoked_at = now(), replaced_by = $2\n         WHERE id = $1 AND revoked_at IS NULL",
    )
    .bind(id)
    .bind(replaced_by)
    .execute(connection)
    .await
    .map(|_| ())
    .map_err(ApplicationError::from)
}

/// Revokes every live token in a rotation family.
///
/// Returns the number of rows changed, which the caller logs: a family of one is a normal logout,
/// a family of several means a leaked token was presented.
pub async fn revoke_family(
    connection: &mut PgConnection,
    family_id: Uuid,
) -> Result<u64, ApplicationError> {
    sqlx::query(
        "UPDATE refresh_tokens\n         SET revoked_at = now()\n         WHERE family_id = $1 AND revoked_at IS NULL",
    )
    .bind(family_id)
    .execute(connection)
    .await
    .map(|result| result.rows_affected())
    .map_err(ApplicationError::from)
}

/// Records a successful login in `users.last_login_at`.
///
/// `updated_at` is deliberately not touched. A login is not a profile edit, and a client that
/// caches the profile it fetched from `/auth/me` should not see it change every time the user logs
/// in. The column arrives in `0002_add_users_last_login_at.sql`, which is also the template's
/// worked example of an additive migration.
///
/// The caller logs a failure here rather than returning it: the password was already verified, so a
/// bookkeeping write that failed must not turn a correct login into a 500.
pub async fn touch_last_login(
    connection: &mut PgConnection,
    user_id: Uuid,
) -> Result<(), ApplicationError> {
    sqlx::query("UPDATE users SET last_login_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(connection)
        .await
        .map(|_| ())
        .map_err(ApplicationError::from)
}
