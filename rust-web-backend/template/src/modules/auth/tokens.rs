//! JWT access and refresh tokens.
//!
//! Both are signed with the same key and the same algorithm, and both carry the same claim set.
//! Two things keep them apart, and both are load-bearing:
//!
//! - the `typ` claim, checked on every decode, so a refresh token cannot be presented as an
//!   access token (or the reverse, which would let a 15-minute token be exchanged for a
//!   30-day one forever);
//! - the fact that only refresh tokens have a row in `refresh_tokens`, which is what makes them
//!   revocable.
//!
//! # Validation
//!
//! The validation is explicit rather than defaulted:
//!
//! - **One algorithm, allow-listed.** `Validation::new(Algorithm::HS256)` and an explicit
//!   `algorithms` list: the `alg: none` and "sign it with the public key as HMAC" attacks both
//!   depend on the decoder trusting the header. This one never reads the header's algorithm to
//!   decide what to accept.
//! - **`exp` and `nbf` are required and checked**, with no leeway. A token is valid in a closed
//!   interval, not "roughly now".
//! - **`iss` and `aud` are required and compared**, so a token minted for another service that
//!   shares the key is rejected here.
//!
//! # Lifetimes
//!
//! `iat`/`nbf`/`exp` are Unix timestamps in seconds, and the timestamps written into the
//! database are derived from the same clock reading as the claims, so a token cannot be accepted
//! by the signer and simultaneously refused by the row it is checked against.

use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{config::AuthSettings, errors::ApplicationError};

use super::role::Role;

/// The one algorithm this service signs and accepts.
const ALGORITHM: Algorithm = Algorithm::HS256;

/// Claims every token must carry, so a token with a missing `aud` is rejected rather than
/// skipped over.
const REQUIRED_CLAIMS: [&str; 6] = ["exp", "nbf", "iat", "iss", "aud", "sub"];

/// Which kind of token this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TokenType {
    /// Short-lived, presented on every request, never stored.
    Access,
    /// Long-lived, presented only to `/auth/refresh`, tracked so it can be revoked.
    Refresh,
}

/// Everything a token asserts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    /// User id.
    pub sub: Uuid,
    /// Issuer, compared against configuration.
    pub iss: String,
    /// Audience, compared against configuration.
    pub aud: String,
    /// Expiry, Unix seconds.
    pub exp: i64,
    /// Not before, Unix seconds.
    pub nbf: i64,
    /// Issued at, Unix seconds.
    pub iat: i64,
    /// Token id. Recorded in `refresh_tokens` for refresh tokens; unique either way, so it can be
    /// quoted in a log line or an incident report.
    pub jti: Uuid,
    /// Role at the moment of issue.
    pub role: Role,
    /// Access or refresh.
    pub typ: TokenType,
}

/// Signs and verifies tokens with the configured secret.
///
/// Cheap to construct: it borrows the settings, holds no connection and keeps no state. A
/// long-lived signer would only add a lifetime to manage.
#[derive(Debug, Clone, Copy)]
pub struct TokenIssuer<'a> {
    settings: &'a AuthSettings,
}

impl<'a> TokenIssuer<'a> {
    /// Builds a signer over the authentication settings.
    pub fn new(settings: &'a AuthSettings) -> Self {
        Self { settings }
    }

    /// Issues an access token, returning it and the instant it expires.
    pub fn issue_access(
        &self,
        user_id: Uuid,
        role: Role,
    ) -> Result<(String, OffsetDateTime), ApplicationError> {
        let issued_at = OffsetDateTime::now_utc();
        let expires_at = issued_at + time::Duration::seconds(self.settings.access_token_ttl_s);

        let claims = self.claims(
            user_id,
            role,
            TokenType::Access,
            Uuid::new_v4(),
            issued_at,
            expires_at,
        );
        let token = self.sign(&claims)?;

        Ok((token, expires_at))
    }

    /// Issues a refresh token for a caller-chosen `jti` and expiry.
    ///
    /// The `jti` is an argument rather than generated here because the caller has to write the
    /// matching row before the token can be used; generating it twice would produce a token with
    /// no row, which is indistinguishable from a revoked one.
    pub fn issue_refresh(
        &self,
        user_id: Uuid,
        role: Role,
        jti: Uuid,
        issued_at: OffsetDateTime,
        expires_at: OffsetDateTime,
    ) -> Result<String, ApplicationError> {
        let claims = self.claims(
            user_id,
            role,
            TokenType::Refresh,
            jti,
            issued_at,
            expires_at,
        );
        self.sign(&claims)
    }

    /// How long a refresh token lives, from configuration.
    pub fn refresh_lifetime(&self) -> time::Duration {
        time::Duration::seconds(self.settings.refresh_token_ttl_s)
    }

    /// How long an access token lives, from configuration.
    pub fn access_lifetime(&self) -> time::Duration {
        time::Duration::seconds(self.settings.access_token_ttl_s)
    }

    /// Verifies a token and returns its claims, refusing the wrong token type.
    pub fn verify(&self, token: &str, expected: TokenType) -> Result<Claims, ApplicationError> {
        let mut validation = Validation::new(ALGORITHM);
        // One algorithm, named here rather than taken from the token header.
        validation.algorithms = vec![ALGORITHM];
        validation.validate_exp = true;
        validation.validate_nbf = true;
        // No leeway: a token is valid in a closed interval, and clock skew between the signer and
        // the verifier is zero because they are the same process.
        validation.leeway = 0;
        validation.set_required_spec_claims(&REQUIRED_CLAIMS);
        validation.set_audience(&[self.settings.jwt_audience.as_str()]);
        validation.set_issuer(&[self.settings.jwt_issuer.as_str()]);

        let decoded =
            decode::<Claims>(token, &DecodingKey::from_secret(self.secret()), &validation)
                .map_err(|error| rejection(error.kind()))?;

        if decoded.claims.typ != expected {
            return Err(ApplicationError::Unauthenticated {
                reason: match expected {
                    TokenType::Access => "expected an access token, got a refresh token",
                    TokenType::Refresh => "expected a refresh token, got an access token",
                },
            });
        }

        Ok(decoded.claims)
    }

    fn claims(
        &self,
        user_id: Uuid,
        role: Role,
        typ: TokenType,
        jti: Uuid,
        issued_at: OffsetDateTime,
        expires_at: OffsetDateTime,
    ) -> Claims {
        Claims {
            sub: user_id,
            iss: self.settings.jwt_issuer.clone(),
            aud: self.settings.jwt_audience.clone(),
            exp: expires_at.unix_timestamp(),
            // Valid from one second before issue, not from issue: a token minted on this node
            // and verified on another within the same second must not be refused.
            nbf: issued_at.unix_timestamp() - 1,
            iat: issued_at.unix_timestamp(),
            jti,
            role,
            typ,
        }
    }

    fn sign(&self, claims: &Claims) -> Result<String, ApplicationError> {
        encode(
            &Header::new(ALGORITHM),
            claims,
            &EncodingKey::from_secret(self.secret()),
        )
        .map_err(|error| {
            ApplicationError::internal(anyhow::anyhow!("token encoding failed: {error}"))
        })
    }

    fn secret(&self) -> &[u8] {
        self.settings.jwt_secret.expose().as_bytes()
    }
}

/// Maps a `jsonwebtoken` failure onto a client-visible rejection.
///
/// The reasons are fixed strings, one per class of failure, and they say what to do rather than
/// what the library said. None of them echoes the token.
fn rejection(kind: &jsonwebtoken::errors::ErrorKind) -> ApplicationError {
    use jsonwebtoken::errors::ErrorKind;

    let reason = match kind {
        ErrorKind::ExpiredSignature => "token has expired",
        ErrorKind::ImmatureSignature => "token is not valid yet",
        ErrorKind::InvalidSignature => "token signature is not valid",
        ErrorKind::InvalidAlgorithm | ErrorKind::InvalidAlgorithmName => {
            "token algorithm is not allowed"
        },
        ErrorKind::InvalidAudience => "token audience is not valid",
        ErrorKind::InvalidIssuer => "token issuer is not valid",
        ErrorKind::MissingRequiredClaim(_) => "token is missing a required claim",
        _ => "token is malformed",
    };

    ApplicationError::Unauthenticated { reason }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Secret;
    use std::collections::HashSet;

    fn settings() -> AuthSettings {
        AuthSettings {
            jwt_secret: Secret::new("0123456789abcdef0123456789abcdef"),
            jwt_issuer: "https://issuer.test".to_owned(),
            jwt_audience: "api".to_owned(),
            access_token_ttl_s: 900,
            refresh_token_ttl_s: 2_592_000,
            ..AuthSettings::default()
        }
    }

    #[test]
    fn an_access_token_round_trips() {
        let settings = settings();
        let issuer = TokenIssuer::new(&settings);
        let user_id = Uuid::new_v4();

        let (token, expires_at) = issuer.issue_access(user_id, Role::Admin).expect("issue");
        let claims = issuer.verify(&token, TokenType::Access).expect("verify");

        assert_eq!(claims.sub, user_id);
        assert_eq!(claims.role, Role::Admin);
        assert_eq!(claims.typ, TokenType::Access);
        assert_eq!(claims.iss, "https://issuer.test");
        assert_eq!(claims.aud, "api");
        assert_eq!(claims.exp, expires_at.unix_timestamp());
    }

    #[test]
    fn a_refresh_token_cannot_be_used_as_an_access_token() {
        let settings = settings();
        let issuer = TokenIssuer::new(&settings);
        let user_id = Uuid::new_v4();
        let now = OffsetDateTime::now_utc();

        let token = issuer
            .issue_refresh(
                user_id,
                Role::User,
                Uuid::new_v4(),
                now,
                now + time::Duration::days(30),
            )
            .expect("issue");

        let error = issuer
            .verify(&token, TokenType::Access)
            .expect_err("refresh token must not be accepted as access");
        assert_eq!(error.status(), axum::http::StatusCode::UNAUTHORIZED);
        assert!(issuer.verify(&token, TokenType::Refresh).is_ok());
    }

    #[test]
    fn an_expired_token_is_rejected() {
        let settings = settings();
        let issuer = TokenIssuer::new(&settings);
        let user_id = Uuid::new_v4();
        let long_ago = OffsetDateTime::now_utc() - time::Duration::hours(2);

        // Issued and expired before the access TTL: the claims, not the signer, decide validity.
        let claims = Claims {
            sub: user_id,
            iss: settings.jwt_issuer.clone(),
            aud: settings.jwt_audience.clone(),
            exp: (long_ago + time::Duration::minutes(15)).unix_timestamp(),
            nbf: long_ago.unix_timestamp(),
            iat: long_ago.unix_timestamp(),
            jti: Uuid::new_v4(),
            role: Role::User,
            typ: TokenType::Access,
        };
        let token = issuer.sign(&claims).expect("sign");

        let error = issuer
            .verify(&token, TokenType::Access)
            .expect_err("expired");
        assert_eq!(error.detail().as_deref(), Some("token has expired"));
    }

    #[test]
    fn a_token_that_is_not_valid_yet_is_rejected() {
        let settings = settings();
        let issuer = TokenIssuer::new(&settings);
        let later = OffsetDateTime::now_utc() + time::Duration::hours(1);

        let claims = Claims {
            sub: Uuid::new_v4(),
            iss: settings.jwt_issuer.clone(),
            aud: settings.jwt_audience.clone(),
            exp: (later + time::Duration::minutes(15)).unix_timestamp(),
            nbf: later.unix_timestamp(),
            iat: later.unix_timestamp(),
            jti: Uuid::new_v4(),
            role: Role::User,
            typ: TokenType::Access,
        };
        let token = issuer.sign(&claims).expect("sign");

        let error = issuer
            .verify(&token, TokenType::Access)
            .expect_err("not yet valid");
        assert_eq!(error.detail().as_deref(), Some("token is not valid yet"));
    }

    #[test]
    fn a_token_for_another_audience_is_rejected() {
        let signing = settings();
        let mut verifying = settings();
        verifying.jwt_audience = "another-api".to_owned();

        let token = TokenIssuer::new(&signing)
            .issue_access(Uuid::new_v4(), Role::User)
            .expect("issue")
            .0;

        let error = TokenIssuer::new(&verifying)
            .verify(&token, TokenType::Access)
            .expect_err("wrong audience");
        assert_eq!(error.status(), axum::http::StatusCode::UNAUTHORIZED);
    }

    #[test]
    fn a_token_from_another_issuer_is_rejected() {
        let signing = settings();
        let mut verifying = settings();
        verifying.jwt_issuer = "https://elsewhere.test".to_owned();

        let token = TokenIssuer::new(&signing)
            .issue_access(Uuid::new_v4(), Role::User)
            .expect("issue")
            .0;

        assert!(
            TokenIssuer::new(&verifying)
                .verify(&token, TokenType::Access)
                .is_err()
        );
    }

    #[test]
    fn a_token_signed_with_another_secret_is_rejected() {
        let mut other = settings();
        other.jwt_secret = Secret::new("ffffffffffffffffffffffffffffffff");

        let token = TokenIssuer::new(&other)
            .issue_access(Uuid::new_v4(), Role::User)
            .expect("issue")
            .0;

        assert!(
            TokenIssuer::new(&settings())
                .verify(&token, TokenType::Access)
                .is_err()
        );
    }

    #[test]
    fn a_token_signed_with_another_algorithm_is_rejected() {
        let settings = settings();
        let issuer = TokenIssuer::new(&settings);
        let claims = issuer.claims(
            Uuid::new_v4(),
            Role::User,
            TokenType::Access,
            Uuid::new_v4(),
            OffsetDateTime::now_utc(),
            OffsetDateTime::now_utc() + time::Duration::minutes(15),
        );

        let token = encode(
            &Header::new(Algorithm::HS512),
            &claims,
            &EncodingKey::from_secret(settings.jwt_secret.expose().as_bytes()),
        )
        .expect("sign");

        let error = issuer
            .verify(&token, TokenType::Access)
            .expect_err("algorithm must be refused");
        assert_eq!(
            error.detail().as_deref(),
            Some("token algorithm is not allowed")
        );
    }

    #[test]
    fn garbage_is_rejected_without_describing_it() {
        let settings = settings();
        let error = TokenIssuer::new(&settings)
            .verify("not.a.token", TokenType::Access)
            .expect_err("garbage");

        assert_eq!(error.detail().as_deref(), Some("token is malformed"));
    }

    #[test]
    fn the_required_claim_list_covers_every_claim_the_api_relies_on() {
        assert_eq!(
            REQUIRED_CLAIMS.len(),
            HashSet::<&str>::from_iter(REQUIRED_CLAIMS).len()
        );
        for claim in ["exp", "nbf", "iat", "iss", "aud", "sub"] {
            assert!(REQUIRED_CLAIMS.contains(&claim));
        }
    }
}
