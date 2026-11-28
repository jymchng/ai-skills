//! Request and response bodies for the authentication endpoints.
//!
//! Every request type is validated before a handler sees it ([`crate::http::extractors::ValidatedJson`]),
//! and every response type is a purpose-built DTO rather than a database row. The row carries the
//! password hash; the DTO cannot, because it has no field for it.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;
use validator::Validate;

use crate::errors::ApplicationError;

use super::{role::Role, store::UserRow};

/// Body of `POST /api/v1/auth/register`.
#[derive(Debug, Clone, Deserialize, Validate)]
pub struct RegisterRequest {
    /// Account email. Stored lowercased; the unique constraint is on the stored form.
    #[validate(
        email(message = "must be a valid email address"),
        length(max = 254, message = "must be at most 254 characters")
    )]
    pub email: String,
    /// Cleartext password, hashed before it leaves this process.
    #[validate(length(min = 12, max = 128, message = "must be 12 to 128 characters"))]
    pub password: String,
    /// Name to show in the UI.
    #[validate(length(min = 1, max = 80, message = "must be 1 to 80 characters"))]
    pub display_name: String,
}

/// Body of `POST /api/v1/auth/login`.
///
/// The password is only length-checked: applying the registration rules here would tell an
/// attacker which passwords could never be correct, and would reject credentials created before
/// a rule was introduced.
#[derive(Debug, Clone, Deserialize, Validate)]
pub struct LoginRequest {
    /// Account email, matched case-insensitively.
    #[validate(length(min = 1, max = 254, message = "must be 1 to 254 characters"))]
    pub email: String,
    /// Cleartext password.
    #[validate(length(min = 1, max = 128, message = "must be 1 to 128 characters"))]
    pub password: String,
}

/// Body of `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout`.
#[derive(Debug, Clone, Deserialize, Validate)]
pub struct RefreshRequest {
    /// The refresh token handed out by `/login`, `/register` or a previous `/refresh`.
    #[validate(length(min = 20, max = 4096, message = "must be a refresh token"))]
    pub refresh_token: String,
}

/// The public view of an account.
///
/// No password hash, no `is_active` flag (that is an operator concern, not a client one) and no
/// internal timestamps beyond `created_at`.
#[derive(Debug, Clone, Serialize)]
pub struct UserResponse {
    /// Account identifier.
    pub id: Uuid,
    /// Stored email, which is the lowercased form of what was registered.
    pub email: String,
    /// Display name.
    pub display_name: String,
    /// `user` or `admin`.
    pub role: Role,
    /// Creation time, RFC 3339.
    pub created_at: OffsetDateTime,
}

impl UserResponse {
    /// Projects a row into the public view.
    ///
    /// Fails rather than defaulting when the stored role is not one this build knows: an unknown
    /// role is a deployment mismatch, and guessing would either escalate or downgrade the caller.
    pub fn from_row(row: &UserRow) -> Result<Self, ApplicationError> {
        Ok(Self {
            id: row.id,
            email: row.email.clone(),
            display_name: row.display_name.clone(),
            role: Role::parse(&row.role).ok_or_else(|| {
                ApplicationError::internal(anyhow::anyhow!(
                    "stored role {:?} is not one this build understands",
                    row.role
                ))
            })?,
            created_at: row.created_at,
        })
    }
}

/// An access/refresh pair, as returned by `login` and `refresh`.
#[derive(Debug, Clone, Serialize)]
pub struct TokenPair {
    /// Bearer token for the `Authorization` header.
    pub access_token: String,
    /// Always `Bearer`; RFC 6750 requires the field, and a client that hard-codes the scheme is a
    /// client that breaks when it changes.
    pub token_type: &'static str,
    /// Access-token lifetime in seconds.
    pub expires_in: i64,
    /// Token to present at `/auth/refresh`.
    pub refresh_token: String,
    /// Refresh-token lifetime in seconds.
    pub refresh_expires_in: i64,
}

impl TokenPair {
    /// Builds a pair, filling in the invariant fields.
    pub fn new(
        access_token: String,
        expires_in: i64,
        refresh_token: String,
        refresh_expires_in: i64,
    ) -> Self {
        Self {
            access_token,
            token_type: "Bearer",
            expires_in,
            refresh_token,
            refresh_expires_in,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(role: &str) -> UserRow {
        UserRow {
            id: Uuid::new_v4(),
            email: "someone@example.test".to_owned(),
            password_hash: "$argon2id$secret".to_owned(),
            display_name: "Some One".to_owned(),
            role: role.to_owned(),
            is_active: true,
            created_at: OffsetDateTime::now_utc(),
        }
    }

    #[test]
    fn the_public_view_never_contains_the_password_hash() {
        let rendered =
            serde_json::to_string(&UserResponse::from_row(&row("user")).expect("projection"))
                .expect("serializable");

        assert!(!rendered.contains("argon2"));
        assert!(!rendered.contains("password"));
        assert!(rendered.contains("someone@example.test"));
    }

    #[test]
    fn an_unknown_stored_role_is_a_server_error() {
        let error = UserResponse::from_row(&row("superuser")).expect_err("unknown role");
        assert_eq!(
            error.status(),
            axum::http::StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[test]
    fn the_token_pair_reports_the_wire_contract() {
        let pair = TokenPair::new("access".to_owned(), 900, "refresh".to_owned(), 2_592_000);
        let rendered = serde_json::to_value(&pair).expect("serializable");

        assert_eq!(rendered["token_type"], "Bearer");
        assert_eq!(rendered["expires_in"], 900);
        assert_eq!(rendered["refresh_expires_in"], 2_592_000);
    }

    #[test]
    fn registration_refuses_a_password_that_is_too_short() {
        let request = RegisterRequest {
            email: "someone@example.test".to_owned(),
            password: "short".to_owned(),
            display_name: "Some One".to_owned(),
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("password"));
    }

    #[test]
    fn registration_refuses_a_malformed_email() {
        let request = RegisterRequest {
            email: "not-an-email".to_owned(),
            password: "correct horse battery staple".to_owned(),
            display_name: "Some One".to_owned(),
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("email"));
    }

    #[test]
    fn a_well_formed_registration_validates() {
        let request = RegisterRequest {
            email: "someone@example.test".to_owned(),
            password: "correct horse battery staple".to_owned(),
            display_name: "Some One".to_owned(),
        };

        request.validate().expect("valid");
    }
}
