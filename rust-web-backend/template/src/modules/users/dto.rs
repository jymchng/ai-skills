//! Wire types for `/api/v1/users`.
//!
//! Two rules, and both are visible in the signatures:
//!
//! - **A request type is validated before a handler sees it.** [`CreateUserRequest`] derives
//!   [`Validate`]; [`UpdateUserRequest`] implements it by hand because its rules are conditional
//!   (a field that is absent is not validated, and a patch that changes nothing is itself an
//!   error). Either way the handler receives a value that has already passed
//!   [`crate::http::extractors::ValidatedJson`], and a rejection is the same RFC 9457 problem
//!   document every other failure produces.
//! - **A response type is not a row.** [`UserResponse`] is built from [`UserRecord`] field by
//!   field, so adding a column to the table cannot silently add it to the API. The row has no
//!   password hash to leak; the DTO additionally has no field for `role`'s raw string, because a
//!   client should never see a role name this build does not understand.

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;
use validator::{Validate, ValidationError, ValidationErrors, validate_email};

use crate::{errors::ApplicationError, modules::auth::Role};

use super::models::UserRecord;

/// Longest email this API stores, matching the column's intent (RFC 5321 puts the path at 254).
const MAX_EMAIL_LENGTH: usize = 254;

/// Shortest password this API accepts for a *newly set* password.
const MIN_PASSWORD_LENGTH: usize = 12;

/// Longest password this API accepts.
const MAX_PASSWORD_LENGTH: usize = 128;

/// Longest display name, in characters.
const MAX_DISPLAY_NAME_LENGTH: usize = 80;

/// Body of `POST /api/v1/users`.
///
/// `role` and `is_active` default to the safe values (`user`, active) rather than to "whatever
/// the database says": a request that cannot set a role must not be able to inherit `admin` from
/// a column default either.
#[derive(Debug, Clone, Deserialize, Validate)]
pub struct CreateUserRequest {
    /// Account email. Normalised to lowercase by the service before it is stored.
    #[validate(
        email(message = "must be a valid email address"),
        length(max = 254, message = "must be at most 254 characters")
    )]
    pub email: String,
    /// Cleartext password, hashed before it leaves the process.
    #[validate(length(min = 12, max = 128, message = "must be 12 to 128 characters"))]
    pub password: String,
    /// Name to show in the UI.
    #[validate(
        length(min = 1, max = 80, message = "must be 1 to 80 characters"),
        custom(function = "not_blank")
    )]
    pub display_name: String,
    /// Role to grant. Absent means `user`.
    #[serde(default)]
    pub role: Option<Role>,
    /// Whether the account may authenticate at all. Absent means active.
    #[serde(default)]
    pub is_active: Option<bool>,
}

/// Body of `PATCH /api/v1/users/{id}`.
///
/// A patch, not a replacement: every field is optional and an absent field means "unchanged".
/// `PUT` semantics would force a client to resend an email it does not intend to change, and the
/// first version of a client that forgets is the version that wipes a field.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateUserRequest {
    /// New email address.
    pub email: Option<String>,
    /// New display name.
    pub display_name: Option<String>,
    /// New cleartext password. Only the account itself may send this.
    pub password: Option<String>,
    /// New role. Only an administrator may send this.
    pub role: Option<Role>,
    /// New active flag. Only an administrator may send this.
    pub is_active: Option<bool>,
}

impl UpdateUserRequest {
    /// Whether this patch changes nothing.
    pub fn is_empty(&self) -> bool {
        self.email.is_none()
            && self.display_name.is_none()
            && self.password.is_none()
            && self.role.is_none()
            && self.is_active.is_none()
    }
}

impl Validate for UpdateUserRequest {
    /// Validated by hand, because every rule here is conditional on presence.
    ///
    /// An empty patch is an error rather than a no-op: answering `200` to a request that changed
    /// nothing leaves the client unable to tell a typo in a field name (which serde ignores) from
    /// a successful update.
    fn validate(&self) -> Result<(), ValidationErrors> {
        let mut errors = ValidationErrors::new();

        if self.is_empty() {
            errors.add(
                "body",
                ValidationError::new("empty_patch")
                    .with_message("a patch must change at least one field"),
            );
        }

        if let Some(email) = &self.email {
            let email = email.trim();
            if email.chars().count() > MAX_EMAIL_LENGTH {
                errors.add(
                    "email",
                    ValidationError::new("length").with_message("must be at most 254 characters"),
                );
            } else if !validate_email(email) {
                errors.add(
                    "email",
                    ValidationError::new("email").with_message("must be a valid email address"),
                );
            }
        }

        if let Some(display_name) = &self.display_name {
            let length = display_name.trim().chars().count();
            if length == 0 {
                errors.add(
                    "display_name",
                    ValidationError::new("blank").with_message("must not be blank"),
                );
            } else if length > MAX_DISPLAY_NAME_LENGTH {
                errors.add(
                    "display_name",
                    ValidationError::new("length").with_message("must be at most 80 characters"),
                );
            }
        }

        if let Some(password) = &self.password {
            let length = password.chars().count();
            if length < MIN_PASSWORD_LENGTH || length > MAX_PASSWORD_LENGTH {
                errors.add(
                    "password",
                    ValidationError::new("length").with_message("must be 12 to 128 characters"),
                );
            }
        }

        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors)
        }
    }
}

/// A validator rule shared by the create and update paths.
///
/// `length(min = 1)` alone would accept a name of three spaces, which a UI then renders as an
/// empty row — a validation rule that the database cannot state, so it lives here.
pub(crate) fn not_blank(value: &str) -> Result<(), ValidationError> {
    if value.trim().is_empty() {
        return Err(ValidationError::new("blank").with_message("must not be blank"));
    }

    Ok(())
}

/// The public view of an account.
///
/// `is_active` is included here and not in the authentication module's response on purpose: this
/// endpoint is how an account learns what an operator has done to it, and a disabled account that
/// cannot see the flag has no way to ask why it cannot log in.
#[derive(Debug, Clone, Serialize)]
pub struct UserResponse {
    /// Account identifier.
    pub id: Uuid,
    /// Stored email, which is the lowercased form.
    pub email: String,
    /// Display name.
    pub display_name: String,
    /// `user` or `admin`.
    pub role: Role,
    /// Whether the account may authenticate.
    pub is_active: bool,
    /// Creation time, RFC 3339.
    pub created_at: OffsetDateTime,
    /// Last write, RFC 3339.
    pub updated_at: OffsetDateTime,
}

impl UserResponse {
    /// Projects a row into the public view.
    ///
    /// Fails rather than defaulting when the stored role is not one this build knows: silently
    /// mapping it to `user` would downgrade a privileged account, and mapping it to `admin` would
    /// escalate one. A `500` with the raw value in the log is the honest outcome.
    pub fn from_record(record: &UserRecord) -> Result<Self, ApplicationError> {
        Ok(Self {
            id: record.id,
            email: record.email.clone(),
            display_name: record.display_name.clone(),
            role: Role::parse(&record.role).ok_or_else(|| {
                ApplicationError::internal(anyhow::anyhow!(
                    "stored role {:?} is not one this build understands",
                    record.role
                ))
            })?,
            is_active: record.is_active,
            created_at: record.created_at,
            updated_at: record.updated_at,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(role: &str) -> UserRecord {
        UserRecord {
            id: Uuid::new_v4(),
            email: "someone@example.test".to_owned(),
            display_name: "Some One".to_owned(),
            role: role.to_owned(),
            is_active: true,
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        }
    }

    fn create_request() -> CreateUserRequest {
        CreateUserRequest {
            email: "someone@example.test".to_owned(),
            password: "correct horse battery staple".to_owned(),
            display_name: "Some One".to_owned(),
            role: None,
            is_active: None,
        }
    }

    #[test]
    fn a_well_formed_creation_validates() {
        create_request().validate().expect("valid");
    }

    #[test]
    fn a_malformed_email_is_rejected_at_creation() {
        let request = CreateUserRequest {
            email: "not-an-email".to_owned(),
            ..create_request()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("email"));
    }

    #[test]
    fn a_short_password_is_rejected_at_creation() {
        let request = CreateUserRequest {
            password: "short".to_owned(),
            ..create_request()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("password"));
    }

    #[test]
    fn a_blank_display_name_is_rejected_at_creation() {
        let request = CreateUserRequest {
            display_name: "   ".to_owned(),
            ..create_request()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("display_name"));
    }

    #[test]
    fn an_empty_patch_is_a_validation_error() {
        let errors = UpdateUserRequest::default()
            .validate()
            .expect_err("must fail");
        assert!(errors.field_errors().contains_key("body"));
    }

    #[test]
    fn a_single_field_patch_validates() {
        let request = UpdateUserRequest {
            display_name: Some("New Name".to_owned()),
            ..UpdateUserRequest::default()
        };

        request.validate().expect("valid");
    }

    #[test]
    fn a_patch_cannot_blank_a_display_name() {
        let request = UpdateUserRequest {
            display_name: Some("  ".to_owned()),
            ..UpdateUserRequest::default()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("display_name"));
    }

    #[test]
    fn a_patch_cannot_lower_a_password_below_the_floor() {
        let request = UpdateUserRequest {
            password: Some("elevenchars".to_owned()),
            ..UpdateUserRequest::default()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("password"));
    }

    #[test]
    fn a_patch_with_a_malformed_email_is_rejected() {
        let request = UpdateUserRequest {
            email: Some("still-not-an-email".to_owned()),
            ..UpdateUserRequest::default()
        };

        let errors = request.validate().expect_err("must fail");
        assert!(errors.field_errors().contains_key("email"));
    }

    #[test]
    fn the_public_view_has_no_credential_field() {
        let rendered =
            serde_json::to_string(&UserResponse::from_record(&record("user")).expect("projection"))
                .expect("serializable");

        assert!(!rendered.contains("password"));
        assert!(!rendered.contains("argon2"));
        assert!(rendered.contains("someone@example.test"));
    }

    #[test]
    fn an_unknown_stored_role_is_a_server_error_not_a_default() {
        let error = UserResponse::from_record(&record("owner")).expect_err("unknown role");
        assert_eq!(
            error.status(),
            axum::http::StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[test]
    fn roles_are_parsed_from_their_stored_names() {
        assert_eq!(
            UserResponse::from_record(&record("admin"))
                .expect("known role")
                .role,
            Role::Admin
        );
    }
}
