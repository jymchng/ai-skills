//! The rules of authentication, independent of HTTP.
//!
//! Handlers translate; this module decides. Everything here is expressed in terms of
//! [`ApplicationError`], so the same rule produces the same problem document no matter which
//! endpoint triggers it.
//!
//! # Decisions worth stating plainly
//!
//! - **One error for a failed login.** Unknown email and wrong password are the same `401` with
//!   the same detail, and take the same time (see [`super::password::burn`]). Anything else tells
//!   an attacker which addresses are registered.
//! - **Rotation is a transaction.** Writing the replacement and revoking the presented token are
//!   one commit, so a crash between them cannot leave a client holding a token that was never
//!   recorded, nor a revoked token with no replacement.
//! - **Reuse revokes the family.** An already-revoked token being presented again is the
//!   signature of a leaked refresh token; the safe response is to log out the whole chain.
//! - **Roles come from the database, not the request.** Registration always creates a `user`.

use std::sync::Arc;

use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{config::Settings, errors::ApplicationError, state::AppState};

use super::{
    dto::{LoginRequest, RegisterRequest, TokenPair, UserResponse},
    password,
    role::Role,
    store::{self, UserRow},
    tokens::{TokenIssuer, TokenType},
};

/// Account lifecycle: registration, login, rotation and logout.
#[derive(Debug, Clone)]
pub struct AuthService {
    settings: Arc<Settings>,
    pool: PgPool,
}

impl AuthService {
    /// Builds the service from request state.
    ///
    /// Constructing one per request is deliberate: it holds two `Arc`s and a pool handle, all
    /// cheap to clone, and it keeps `AppState` free of a struct that would exist only to be
    /// cloned out of it again.
    pub fn new(state: &AppState) -> Self {
        Self {
            settings: state.settings_arc(),
            pool: state.database().clone(),
        }
    }

    /// Creates an account.
    ///
    /// The hash is computed before the row is inserted, so a duplicate email still costs the same
    /// time as a successful one — otherwise the `409` would be a faster "this address exists".
    pub async fn register(
        &self,
        request: RegisterRequest,
    ) -> Result<UserResponse, ApplicationError> {
        let email = normalise_email(&request.email);
        let password_hash = password::hash(Arc::clone(&self.settings), request.password).await?;

        let mut connection = self.pool.acquire().await?;
        let row = store::insert_user(
            &mut connection,
            &email,
            &password_hash,
            request.display_name.trim(),
            Role::User,
        )
        .await?;

        tracing::info!(user_id = %row.id, "account registered");
        UserResponse::from_row(&row)
    }

    /// Exchanges credentials for a token pair.
    pub async fn login(&self, request: LoginRequest) -> Result<TokenPair, ApplicationError> {
        let email = normalise_email(&request.email);
        let mut connection = self.pool.acquire().await?;

        let Some(user) = store::find_user_by_email(&mut connection, &email).await? else {
            // Costs the same as a verification, so the response time does not reveal whether the
            // account exists.
            password::burn(Arc::clone(&self.settings), request.password).await?;
            return Err(invalid_credentials());
        };

        let matched = password::verify(
            Arc::clone(&self.settings),
            request.password,
            user.password_hash.clone(),
        )
        .await?;

        if !matched {
            return Err(invalid_credentials());
        }

        if !user.is_active {
            return Err(ApplicationError::Forbidden {
                reason: "this account is disabled",
            });
        }

        let role = role_of(&user)?;
        let issued = self
            .issue_pair(&mut connection, &user, role, Uuid::new_v4())
            .await?;

        // After the tokens exist, and never fatal: the credentials were correct, so a bookkeeping
        // write that failed is worth a warning and nothing else. Failing here would answer 500 to a
        // login that worked and invite the client to retry it.
        if let Err(error) = store::touch_last_login(&mut connection, user.id).await {
            tracing::warn!(
                user_id = %user.id,
                error = %error,
                "could not record the last login"
            );
        }

        Ok(issued.response)
    }

    /// Rotates a refresh token: revokes the presented one and issues a replacement.
    pub async fn refresh(&self, refresh_token: &str) -> Result<TokenPair, ApplicationError> {
        let issuer = TokenIssuer::new(&self.settings.auth);
        let claims = issuer.verify(refresh_token, TokenType::Refresh)?;

        let mut transaction = self.pool.begin().await?;

        let Some(stored) = store::lock_refresh_token(&mut transaction, claims.jti).await? else {
            return Err(ApplicationError::Unauthenticated {
                reason: "refresh token is not recognised",
            });
        };

        if stored.user_id != claims.sub {
            // A signed token whose subject disagrees with its own row: the row wins, and the
            // disagreement is worth an error line.
            tracing::error!(
                token_id = %stored.id,
                "refresh token subject does not match its stored owner"
            );
            return Err(ApplicationError::Unauthenticated {
                reason: "refresh token does not belong to this account",
            });
        }

        if stored.revoked_at.is_some() {
            // Reuse. Either the client retried a request that already succeeded, or the token
            // leaked. Both are answered the same way: the chain dies.
            let revoked = store::revoke_family(&mut transaction, stored.family_id).await?;
            transaction.commit().await?;
            tracing::warn!(
                user_id = %stored.user_id,
                family_id = %stored.family_id,
                revoked,
                "refresh token reuse detected; the whole family has been revoked"
            );
            return Err(ApplicationError::Unauthenticated {
                reason: "refresh token has already been used",
            });
        }

        if stored.expires_at <= OffsetDateTime::now_utc() {
            return Err(ApplicationError::Unauthenticated {
                reason: "refresh token has expired",
            });
        }

        let Some(user) = store::find_user_by_id(&mut transaction, stored.user_id).await? else {
            return Err(ApplicationError::Unauthenticated {
                reason: "refresh token does not belong to an account",
            });
        };

        if !user.is_active {
            return Err(ApplicationError::Forbidden {
                reason: "this account is disabled",
            });
        }

        let role = role_of(&user)?;
        let pair = self
            .issue_pair(&mut transaction, &user, role, stored.family_id)
            .await?;

        // The replacement is inserted first: `replaced_by` is a foreign key, so recording it
        // before the replacement exists would violate the constraint.
        store::revoke_refresh_token(&mut transaction, stored.id, Some(pair.refresh_jti)).await?;

        transaction.commit().await?;
        Ok(pair.response)
    }

    /// Revokes the rotation chain that `refresh_token` belongs to.
    ///
    /// Answers `204` even when the token is unknown to this database: a logout that reports
    /// whether a token was real is a token-validity oracle. A token that does not verify at all
    /// is still a `401`, because that is a broken client rather than an unknown session.
    pub async fn logout(&self, refresh_token: &str) -> Result<(), ApplicationError> {
        let issuer = TokenIssuer::new(&self.settings.auth);
        let claims = issuer.verify(refresh_token, TokenType::Refresh)?;

        let mut connection = self.pool.acquire().await?;
        let Some(stored) = store::find_refresh_token(&mut connection, claims.jti).await? else {
            return Ok(());
        };

        let revoked = store::revoke_family(&mut connection, stored.family_id).await?;
        tracing::info!(user_id = %stored.user_id, revoked, "session revoked");
        Ok(())
    }

    /// Loads the account behind an access token, for `/auth/me`.
    pub async fn profile(&self, user_id: Uuid) -> Result<UserResponse, ApplicationError> {
        let mut connection = self.pool.acquire().await?;

        let Some(user) = store::find_user_by_id(&mut connection, user_id).await? else {
            // The token verifies but the account is gone: deleted between issue and use.
            return Err(ApplicationError::NotFound {
                resource: "account",
            });
        };

        UserResponse::from_row(&user)
    }

    /// Issues an access/refresh pair and records the refresh token on `connection`.
    async fn issue_pair(
        &self,
        connection: &mut PgConnection,
        user: &UserRow,
        role: Role,
        family_id: Uuid,
    ) -> Result<IssuedPair, ApplicationError> {
        let issuer = TokenIssuer::new(&self.settings.auth);
        let issued_at = OffsetDateTime::now_utc();
        let refresh_expires_at = issued_at + issuer.refresh_lifetime();
        let refresh_jti = Uuid::new_v4();

        let (access_token, _) = issuer.issue_access(user.id, role)?;
        let refresh_token =
            issuer.issue_refresh(user.id, role, refresh_jti, issued_at, refresh_expires_at)?;

        store::insert_refresh_token(
            connection,
            refresh_jti,
            user.id,
            family_id,
            issued_at,
            refresh_expires_at,
        )
        .await?;

        Ok(IssuedPair {
            response: TokenPair::new(
                access_token,
                issuer.access_lifetime().whole_seconds(),
                refresh_token,
                issuer.refresh_lifetime().whole_seconds(),
            ),
            refresh_jti,
        })
    }
}

/// A pair plus the id of its refresh token, which rotation needs in order to name the replacement.
struct IssuedPair {
    response: TokenPair,
    refresh_jti: Uuid,
}

/// Trims and lowercases an email for storage.
///
/// `pub(crate)` because the users module writes the same column: one definition, so a
/// registration and an administrator-created account cannot end up with different stored forms
/// of the same address and slip past the unique index.
pub(crate) fn normalise_email(email: &str) -> String {
    email.trim().to_lowercase()
}

/// The one response a failed login produces, whatever the cause.
fn invalid_credentials() -> ApplicationError {
    ApplicationError::Unauthenticated {
        reason: "invalid email or password",
    }
}

/// Parses the stored role, refusing a value this build does not understand.
fn role_of(user: &UserRow) -> Result<Role, ApplicationError> {
    Role::parse(&user.role).ok_or_else(|| {
        ApplicationError::internal(anyhow::anyhow!(
            "account {} has stored role {:?}, which this build does not understand",
            user.id,
            user.role
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emails_are_normalised_before_they_are_stored_or_matched() {
        assert_eq!(
            normalise_email("  Someone@Example.Test "),
            "someone@example.test"
        );
    }

    #[test]
    fn a_failed_login_does_not_say_which_half_was_wrong() {
        let error = invalid_credentials();
        assert_eq!(error.status(), axum::http::StatusCode::UNAUTHORIZED);
        assert_eq!(error.detail().as_deref(), Some("invalid email or password"));
    }

    #[test]
    fn an_unknown_stored_role_is_a_server_error() {
        let user = UserRow {
            id: Uuid::new_v4(),
            email: "someone@example.test".to_owned(),
            password_hash: "hash".to_owned(),
            display_name: "Some One".to_owned(),
            role: "superuser".to_owned(),
            is_active: true,
            created_at: OffsetDateTime::now_utc(),
        };

        assert_eq!(
            role_of(&user).expect_err("unknown role").status(),
            axum::http::StatusCode::INTERNAL_SERVER_ERROR
        );
    }
}
