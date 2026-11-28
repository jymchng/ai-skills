//! This module's failures, in the API's one error vocabulary.
//!
//! There is no `UserError` enum. A second error type would have to be translated into
//! [`ApplicationError`] at every handler anyway, and the translation is the only place where the
//! two vocabularies can disagree — so it is skipped: the constructors below *are* the vocabulary,
//! named after the rule they enforce. `404 user not found` is produced in one place, so it reads
//! the same whichever route hit it.
//!
//! The one function that is not a constructor, [`map_write_error`], converts the single database
//! failure that is genuinely a client problem (a duplicate email) into `409` and leaves
//! everything else as a server-side failure. Guessing more than that would turn constraint names
//! into an API contract by accident.

use crate::errors::ApplicationError;

/// `404` — no account with that id.
///
/// Also used for an id that is not a UUID at all: a value that cannot name a row cannot name an
/// existing row, and answering "malformed" would distinguish the two for no benefit.
pub fn user_not_found() -> ApplicationError {
    ApplicationError::NotFound { resource: "user" }
}

/// `409` — the email is already taken.
///
/// The detail is a fixed sentence rather than the database's: the constraint's text names the
/// index, which is an implementation detail, and repeating it would put schema names in a
/// client-visible body.
pub fn email_taken() -> ApplicationError {
    ApplicationError::Conflict {
        detail: "An account with this email already exists.".to_owned(),
    }
}

/// `403` — the caller is not an administrator.
///
/// `role` and `is_active` are administrative fields: a caller who can set either can grant
/// themselves or another account privileges the operator never intended.
pub fn admin_role_required() -> ApplicationError {
    ApplicationError::Forbidden {
        reason: "admin role required to change a role or the active flag",
    }
}

/// `403` — a password may only be changed by the account that holds it.
///
/// Without this, an administrator could set another account's password and then log in as them:
/// a role check alone is not enough, because "admin" does not mean "may impersonate".
pub fn password_is_owner_only() -> ApplicationError {
    ApplicationError::Forbidden {
        reason: "a password may only be changed by the account that holds it",
    }
}

/// `409` — the change would leave the deployment with no way in.
///
/// A conflict rather than a `403`: the caller is allowed to demote administrators, just not the
/// one that is keeping the lights on.
pub fn last_admin_protected() -> ApplicationError {
    ApplicationError::Conflict {
        detail: "The last active administrator cannot be demoted, deactivated or deleted."
            .to_owned(),
    }
}

/// Translates a write against the `users` table into a client-readable failure where one exists.
///
/// `23505` is `unique_violation`. On `users` the only unique constraint besides the primary key
/// is the email one, so mapping it onto [`email_taken`] is accurate rather than hopeful; a
/// primary-key collision would mean a duplicate UUID v4, which is not a client's fault and would
/// end up in the same `409` — the honest way to notice that is the log, not the response.
///
/// Everything else keeps its server-side classification. In particular `23514`
/// (`check_violation`) is *not* mapped: the code only ever binds a role name that the check
/// constraint accepts, so a check violation is a bug in this module, and a `500` that shows up in
/// the error rate is the right way to find it.
pub fn map_write_error(error: sqlx::Error) -> ApplicationError {
    if let sqlx::Error::Database(database_error) = &error {
        if database_error.is_unique_violation() {
            return email_taken();
        }
    }

    ApplicationError::from(error)
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;

    use super::*;

    #[test]
    fn a_missing_account_is_404() {
        assert_eq!(user_not_found().status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn a_duplicate_email_is_409() {
        assert_eq!(email_taken().status(), StatusCode::CONFLICT);
    }

    #[test]
    fn administrative_fields_are_403() {
        assert_eq!(admin_role_required().status(), StatusCode::FORBIDDEN);
        assert_eq!(password_is_owner_only().status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn removing_the_last_admin_is_409_and_not_403() {
        let error = last_admin_protected();
        assert_eq!(error.status(), StatusCode::CONFLICT);
        assert_eq!(
            crate::errors::problem_type(error.slug()),
            "urn:problem-type:conflict"
        );
    }

    #[test]
    fn a_non_database_failure_stays_a_server_error() {
        let mapped = map_write_error(sqlx::Error::RowNotFound);
        assert_eq!(
            mapped.status(),
            StatusCode::INTERNAL_SERVER_ERROR,
            "an unexpected driver failure must not be dressed up as a client error"
        );
    }
}
