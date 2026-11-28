//! The schema itself: constraints, cascades, the additive migration, and transactions.
//!
//! These tests use SQL rather than HTTP on purpose. The API's validation produces a `422` before
//! a statement is ever sent, so HTTP can never prove that the database would have refused the
//! same row — and the database is what protects the data from a script, a migration or a second
//! service. A constraint that exists only in Rust is a constraint that disappears when someone
//! opens `psql`.
//!
//! They also pin the two transaction properties the services depend on: a rolled-back
//! transaction leaves nothing behind, and a committed one is visible afterwards.

mod common;

use sqlx::PgPool;
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

/// A password hash of the right shape. The column's only rule is "not blank", and that belongs in
/// [`a_blank_password_hash_is_refused`]; hashing a real password here would cost ~50 ms per row
/// and prove nothing about the schema.
const HASH: &str = "$argon2id$v=19$m=19456,t=2,p=1$c2NoZW1hLXRlc3Q$c2NoZW1hLXRlc3QtaGFzaA";

/// `23505` is `unique_violation`, `23514` is `check_violation`.
const UNIQUE_VIOLATION: &str = "23505";
const CHECK_VIOLATION: &str = "23514";

fn sql_state(error: &sqlx::Error) -> String {
    error
        .as_database_error()
        .and_then(|database_error| database_error.code())
        .map(|code| code.into_owned())
        .unwrap_or_else(|| format!("not a database error: {error}"))
}

/// Inserts an account with the columns the API always supplies, and nothing else.
async fn insert_user(pool: &PgPool, email: &str) -> Uuid {
    let id = Uuid::new_v4();

    sqlx::query(
        "INSERT INTO users (id, email, password_hash, display_name, role) \
         VALUES ($1, $2, $3, $4, 'user')",
    )
    .bind(id)
    .bind(email)
    .bind(HASH)
    .bind("Schema Test")
    .execute(pool)
    .await
    .expect("insert an account");

    id
}

/// The same insert, with the fields the constraints are about exposed.
async fn try_insert_user(
    pool: &PgPool,
    email: &str,
    password_hash: &str,
    display_name: &str,
    role: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO users (id, email, password_hash, display_name, role) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(Uuid::new_v4())
    .bind(email)
    .bind(password_hash)
    .bind(display_name)
    .bind(role)
    .execute(pool)
    .await
    .map(|_| ())
}

/// Inserts a refresh token whose validity window is given in seconds relative to now.
async fn insert_refresh_token(
    pool: &PgPool,
    user_id: Uuid,
    family_id: Uuid,
    expires_in_s: i64,
) -> Uuid {
    let id = Uuid::new_v4();
    let issued_at = OffsetDateTime::now_utc();

    sqlx::query(
        "INSERT INTO refresh_tokens (id, user_id, family_id, issued_at, expires_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(user_id)
    .bind(family_id)
    .bind(issued_at)
    .bind(issued_at + Duration::seconds(expires_in_s))
    .execute(pool)
    .await
    .expect("insert a refresh token");

    id
}

async fn delete_user(pool: &PgPool, id: Uuid) {
    let _ = sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await;
}

#[tokio::test]
async fn the_email_unique_index_refuses_a_second_account() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let email = common::unique_email("schema-duplicate");
    let id = insert_user(&pool, &email).await;

    let error = try_insert_user(&pool, &email, HASH, "Second", "user")
        .await
        .expect_err("a duplicate email must be refused");

    assert_eq!(sql_state(&error), UNIQUE_VIOLATION, "{error}");

    delete_user(&pool, id).await;
}

#[tokio::test]
async fn an_email_that_is_not_lowercase_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };
    // `users_email_is_lowercase` is what makes the unique index case-insensitive in practice:
    // the mixed-case spelling cannot be stored at all, so it cannot collide with anything.
    let email = format!("MiXeD-{}@Example.Test", Uuid::new_v4());

    let error = try_insert_user(&pool, &email, HASH, "Mixed Case", "user")
        .await
        .expect_err("a stored email must be lowercase");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");
}

#[tokio::test]
async fn an_email_with_surrounding_whitespace_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let email = format!(" schema-trimmed-{}@example.test ", Uuid::new_v4());

    let error = try_insert_user(&pool, &email, HASH, "Untrimmed", "user")
        .await
        .expect_err("a stored email must be trimmed");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");
}

#[tokio::test]
async fn a_blank_display_name_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };

    let error = try_insert_user(
        &pool,
        &common::unique_email("schema-blank-name"),
        HASH,
        "   ",
        "user",
    )
    .await
    .expect_err("a display name of spaces is not a name");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");
}

#[tokio::test]
async fn a_blank_password_hash_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };

    let error = try_insert_user(
        &pool,
        &common::unique_email("schema-blank-hash"),
        "",
        "Blank Hash",
        "user",
    )
    .await
    .expect_err("an empty hash would accept nothing and is not a placeholder");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");
}

#[tokio::test]
async fn an_unknown_role_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };

    // The Rust side parses a role and answers 500 for a value it does not know; the database is
    // what stops such a value being written in the first place.
    let error = try_insert_user(
        &pool,
        &common::unique_email("schema-role"),
        HASH,
        "Unknown Role",
        "superuser",
    )
    .await
    .expect_err("only `user` and `admin` exist");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");
}

#[tokio::test]
async fn an_update_that_predates_its_creation_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };

    let error = sqlx::query(
        "INSERT INTO users (id, email, password_hash, display_name, role, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, 'user', now(), now() - interval '1 hour')",
    )
    .bind(Uuid::new_v4())
    .bind(common::unique_email("schema-timestamps"))
    .bind(HASH)
    .bind("Backwards")
    .execute(&pool)
    .await
    .expect_err("updated_at must not precede created_at");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{}", sql_state(&error));
}

#[tokio::test]
async fn a_refresh_token_that_expires_before_it_was_issued_is_refused() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let user_id = insert_user(&pool, &common::unique_email("schema-expiry")).await;

    let error = sqlx::query(
        "INSERT INTO refresh_tokens (id, user_id, family_id, issued_at, expires_at) \
         VALUES ($1, $2, $3, now(), now() - interval '1 second')",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(Uuid::new_v4())
    .execute(&pool)
    .await
    .expect_err("an already-expired refresh token is a bug, not a session");

    assert_eq!(sql_state(&error), CHECK_VIOLATION, "{error}");

    delete_user(&pool, user_id).await;
}

#[tokio::test]
async fn deleting_an_account_deletes_its_refresh_tokens() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let user_id = insert_user(&pool, &common::unique_email("schema-cascade")).await;
    let family_id = Uuid::new_v4();
    insert_refresh_token(&pool, user_id, family_id, 3_600).await;
    insert_refresh_token(&pool, user_id, family_id, 7_200).await;

    let before: i64 = sqlx::query_scalar("SELECT count(*) FROM refresh_tokens WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .expect("count tokens");
    assert_eq!(before, 2);

    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(&pool)
        .await
        .expect("delete the account");

    let after: i64 = sqlx::query_scalar("SELECT count(*) FROM refresh_tokens WHERE user_id = $1")
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .expect("count tokens");
    assert_eq!(
        after, 0,
        "ON DELETE CASCADE is what makes deleting an account a complete logout"
    );
}

#[tokio::test]
async fn deleting_the_replacement_keeps_the_rotation_record() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let user_id = insert_user(&pool, &common::unique_email("schema-rotation")).await;
    let family_id = Uuid::new_v4();
    let first = insert_refresh_token(&pool, user_id, family_id, 3_600).await;
    let second = insert_refresh_token(&pool, user_id, family_id, 7_200).await;

    sqlx::query("UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $1 WHERE id = $2")
        .bind(second)
        .bind(first)
        .execute(&pool)
        .await
        .expect("record the rotation");

    sqlx::query("DELETE FROM refresh_tokens WHERE id = $1")
        .bind(second)
        .execute(&pool)
        .await
        .expect("delete the replacement");

    let replaced_by: Option<Uuid> =
        sqlx::query_scalar("SELECT replaced_by FROM refresh_tokens WHERE id = $1")
            .bind(first)
            .fetch_one(&pool)
            .await
            .expect("read the revoked token");

    assert_eq!(
        replaced_by, None,
        "ON DELETE SET NULL: deleting the replacement must not delete the audit trail"
    );

    delete_user(&pool, user_id).await;
}

#[tokio::test]
async fn the_additive_column_is_null_until_it_is_written() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let user_id = insert_user(&pool, &common::unique_email("schema-last-login")).await;

    let before: Option<OffsetDateTime> =
        sqlx::query_scalar("SELECT last_login_at FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("read the column the second migration added");
    assert_eq!(
        before, None,
        "the migration adds the column without a default or a backfill"
    );

    sqlx::query("UPDATE users SET last_login_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(&pool)
        .await
        .expect("write the column");

    let after: Option<OffsetDateTime> =
        sqlx::query_scalar("SELECT last_login_at FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .expect("read the column back");
    assert!(after.is_some(), "a login records when it happened");

    delete_user(&pool, user_id).await;
}

#[tokio::test]
async fn a_rolled_back_transaction_leaves_no_row() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let email = common::unique_email("schema-rollback");

    let mut transaction = pool.begin().await.expect("open a transaction");
    sqlx::query(
        "INSERT INTO users (id, email, password_hash, display_name, role) \
         VALUES ($1, $2, $3, $4, 'user')",
    )
    .bind(Uuid::new_v4())
    .bind(&email)
    .bind(HASH)
    .bind("Rolled Back")
    .execute(&mut *transaction)
    .await
    .expect("insert inside the transaction");

    // Visible to the transaction that wrote it...
    let inside: i64 = sqlx::query_scalar("SELECT count(*) FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&mut *transaction)
        .await
        .expect("count inside the transaction");
    assert_eq!(inside, 1);

    transaction.rollback().await.expect("roll back");

    // ...and gone once it ends, which is the property the services' transaction boundaries rely
    // on: a failure halfway through leaves no half-written state.
    let outside: i64 = sqlx::query_scalar("SELECT count(*) FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&pool)
        .await
        .expect("count outside the transaction");
    assert_eq!(outside, 0, "a rolled-back insert must not survive");
}

#[tokio::test]
async fn a_committed_transaction_is_visible_to_other_connections() {
    let Some(pool) = common::connect().await else {
        return;
    };
    let email = common::unique_email("schema-commit");
    let id = Uuid::new_v4();

    let mut transaction = pool.begin().await.expect("open a transaction");
    sqlx::query(
        "INSERT INTO users (id, email, password_hash, display_name, role) \
         VALUES ($1, $2, $3, $4, 'user')",
    )
    .bind(id)
    .bind(&email)
    .bind(HASH)
    .bind("Committed")
    .execute(&mut *transaction)
    .await
    .expect("insert inside the transaction");
    transaction.commit().await.expect("commit");

    let visible: i64 = sqlx::query_scalar("SELECT count(*) FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&pool)
        .await
        .expect("count on another connection");
    assert_eq!(visible, 1, "a committed insert must be visible");

    delete_user(&pool, id).await;
}
