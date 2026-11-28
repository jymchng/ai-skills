//! The authenticated caller, and the extractors that produce one.
//!
//! Authentication is an extractor rather than middleware: a handler that needs a caller says so
//! in its signature, and a route that does not need one cannot accidentally require it. Axum
//! runs `FromRequestParts` extractors before the body is read, so a request with no token is
//! rejected without consuming its payload.
//!
//! Authorisation is a second extractor ([`AdminUser`]) plus [`Principal::require`] for the cases
//! where the requirement depends on the value being acted on — a handler deciding whether the
//! caller owns the row it just loaded.

use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, header, request::Parts},
};
use uuid::Uuid;

use crate::{errors::ApplicationError, state::AppState};

use super::{
    role::Role,
    tokens::{TokenIssuer, TokenType},
};

/// Whoever is making the request, as established by a valid access token.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Principal {
    user_id: Uuid,
    role: Role,
    token_id: Uuid,
}

impl Principal {
    /// Builds a principal from claims that have already been verified.
    ///
    /// `pub(crate)`, not `pub`: outside this crate the only way to obtain a `Principal` must be
    /// to present a token to the [`AuthUser`] extractor. Inside the crate it exists so the
    /// extractor has one construction path and so the users module can test its authorization
    /// rules without forging a JWT — a rule tested through a token is a rule that only runs when
    /// the token machinery does.
    pub(crate) fn from_claims(user_id: Uuid, role: Role, token_id: Uuid) -> Self {
        Self {
            user_id,
            role,
            token_id,
        }
    }

    /// Id of the authenticated user.
    pub fn user_id(&self) -> Uuid {
        self.user_id
    }

    /// Role carried by the token.
    pub fn role(&self) -> Role {
        self.role
    }

    /// `jti` of the access token, which is what an audit log should record rather than the token.
    pub fn token_id(&self) -> Uuid {
        self.token_id
    }

    /// Whether this caller may perform an action requiring `required`.
    pub fn is_allowed(&self, required: Role) -> bool {
        self.role.allows(required)
    }

    /// Fails with `403` unless the caller holds `required`.
    ///
    /// Separate from the [`AdminUser`] extractor because the common case is not a fixed role: a
    /// `user` may edit their own record and nothing else, so the check happens after the handler
    /// has loaded the record and knows who owns it.
    pub fn require(&self, required: Role) -> Result<(), ApplicationError> {
        if self.is_allowed(required) {
            Ok(())
        } else {
            Err(ApplicationError::Forbidden {
                reason: match required {
                    Role::Admin => "admin role required",
                    Role::User => "signed-in user required",
                },
            })
        }
    }

    /// Whether the caller owns a resource owned by `owner`, or is an admin.
    pub fn may_act_on(&self, owner: Uuid) -> Result<(), ApplicationError> {
        if self.user_id == owner || self.role.allows(Role::Admin) {
            Ok(())
        } else {
            // 403, not 404: the resource exists and the caller is authenticated, so the honest
            // answer is that they may not touch it. A `404` here would be a lie that costs a
            // debugging session.
            Err(ApplicationError::Forbidden {
                reason: "this resource belongs to another user",
            })
        }
    }
}

/// Extracts a [`Principal`] from the `Authorization` header, or fails the request.
#[derive(Debug, Clone, Copy)]
pub struct AuthUser(pub Principal);

impl AuthUser {
    /// The wrapped principal.
    pub fn principal(&self) -> Principal {
        self.0
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApplicationError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = bearer_token(&parts.headers)?;

        let claims = TokenIssuer::new(&state.settings().auth).verify(token, TokenType::Access)?;

        Ok(Self(Principal::from_claims(
            claims.sub,
            claims.role,
            claims.jti,
        )))
    }
}

/// A caller who must hold the `admin` role.
///
/// Using this in a handler signature is the clearest statement of intent available: the route
/// fails with `403` before the handler body runs, and a reviewer can see the requirement without
/// reading the implementation.
#[derive(Debug, Clone, Copy)]
pub struct AdminUser(pub Principal);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = ApplicationError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let AuthUser(principal) = AuthUser::from_request_parts(parts, state).await?;
        principal.require(Role::Admin)?;
        Ok(Self(principal))
    }
}

/// Pulls the credential out of `Authorization: Bearer <token>`.
///
/// The scheme is matched case-insensitively because RFC 7235 says it is case-insensitive, and
/// there must be exactly one space. An empty token is a missing token, not a malformed one.
fn bearer_token(headers: &HeaderMap) -> Result<&str, ApplicationError> {
    let header = headers
        .get(header::AUTHORIZATION)
        .ok_or(ApplicationError::Unauthenticated {
            reason: "missing authorization header",
        })?;

    let value = header
        .to_str()
        .map_err(|_| ApplicationError::Unauthenticated {
            reason: "authorization header is not valid ASCII",
        })?;

    let (scheme, token) = value
        .split_once(' ')
        .ok_or(ApplicationError::Unauthenticated {
            reason: "authorization header must be `Bearer <token>`",
        })?;

    if !scheme.eq_ignore_ascii_case("bearer") {
        return Err(ApplicationError::Unauthenticated {
            reason: "authorization scheme must be Bearer",
        });
    }

    let token = token.trim();
    if token.is_empty() {
        return Err(ApplicationError::Unauthenticated {
            reason: "missing bearer token",
        });
    }

    Ok(token)
}

#[cfg(test)]
mod tests {
    use std::{sync::Arc, time::Instant};

    use axum::{Router, body::Body, http::StatusCode, response::Response, routing::get};
    use tower::ServiceExt;

    use super::*;
    use crate::{
        bootstrap::Dependencies,
        config::{AuthSettings, Secret, Settings},
        modules::auth::tokens::Claims,
        observability::metrics::Metrics,
    };

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    fn state() -> AppState {
        let mut settings = Settings::default();
        settings.auth = AuthSettings {
            jwt_secret: Secret::new(SECRET),
            ..AuthSettings::default()
        };

        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://user:password@127.0.0.1:5432/test")
            .expect("lazy pool");

        AppState::new(
            Arc::new(settings),
            Dependencies {
                database: pool,
                metrics: Arc::new(Metrics::new()),
                started_at: Instant::now(),
            },
        )
    }

    fn issuer(state: &AppState) -> TokenIssuer<'_> {
        TokenIssuer::new(&state.settings().auth)
    }

    async fn whoami(AuthUser(principal): AuthUser) -> String {
        format!("{}:{}", principal.user_id(), principal.role())
    }

    async fn admin_only(AdminUser(principal): AdminUser) -> String {
        principal.user_id().to_string()
    }

    fn app(state: &AppState) -> Router {
        Router::new()
            .route("/whoami", get(whoami))
            .route("/admin", get(admin_only))
            .with_state(state.clone())
    }

    async fn call(state: &AppState, path: &str, header: Option<&str>) -> Response {
        let mut builder = axum::http::Request::builder().uri(path);
        if let Some(header) = header {
            builder = builder.header("authorization", header);
        }

        app(state)
            .oneshot(builder.body(Body::empty()).expect("request"))
            .await
            .expect("response")
    }

    async fn problem(response: Response) -> serde_json::Value {
        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .expect("body");
        serde_json::from_slice(&bytes).expect("json")
    }

    #[tokio::test]
    async fn a_valid_access_token_resolves_to_a_principal() {
        let state = state();
        let user_id = Uuid::new_v4();
        let (token, _) = issuer(&state)
            .issue_access(user_id, Role::User)
            .expect("issue");

        let response = call(&state, "/whoami", Some(&format!("Bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn a_missing_header_is_401_with_a_bearer_challenge() {
        let state = state();
        let response = call(&state, "/whoami", None).await;

        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            response
                .headers()
                .get("www-authenticate")
                .and_then(|value| value.to_str().ok()),
            Some("Bearer realm=\"api\"")
        );
        assert_eq!(
            problem(response).await["type"],
            "urn:problem-type:unauthenticated"
        );
    }

    #[tokio::test]
    async fn a_malformed_header_is_401() {
        let state = state();

        for header in ["token-without-scheme", "Basic abc", "Bearer", "Bearer "] {
            let response = call(&state, "/whoami", Some(header)).await;
            assert_eq!(
                response.status(),
                StatusCode::UNAUTHORIZED,
                "header {header:?} must be rejected"
            );
        }
    }

    #[tokio::test]
    async fn the_scheme_is_case_insensitive() {
        let state = state();
        let (token, _) = issuer(&state)
            .issue_access(Uuid::new_v4(), Role::User)
            .expect("issue");

        let response = call(&state, "/whoami", Some(&format!("bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn an_expired_token_is_401() {
        let state = state();
        let long_ago = time::OffsetDateTime::now_utc() - time::Duration::hours(2);
        let auth = &state.settings().auth;

        let claims = Claims {
            sub: Uuid::new_v4(),
            iss: auth.jwt_issuer.clone(),
            aud: auth.jwt_audience.clone(),
            exp: (long_ago + time::Duration::minutes(15)).unix_timestamp(),
            nbf: long_ago.unix_timestamp(),
            iat: long_ago.unix_timestamp(),
            jti: Uuid::new_v4(),
            role: Role::User,
            typ: TokenType::Access,
        };
        let token = jsonwebtoken::encode(
            &jsonwebtoken::Header::new(jsonwebtoken::Algorithm::HS256),
            &claims,
            &jsonwebtoken::EncodingKey::from_secret(SECRET.as_bytes()),
        )
        .expect("sign");

        let response = call(&state, "/whoami", Some(&format!("Bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(problem(response).await["detail"], "token has expired");
    }

    #[tokio::test]
    async fn a_refresh_token_cannot_access_a_protected_route() {
        let state = state();
        let now = time::OffsetDateTime::now_utc();
        let token = issuer(&state)
            .issue_refresh(
                Uuid::new_v4(),
                Role::User,
                Uuid::new_v4(),
                now,
                now + time::Duration::days(30),
            )
            .expect("issue");

        let response = call(&state, "/whoami", Some(&format!("Bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            problem(response).await["detail"],
            "expected an access token, got a refresh token"
        );
    }

    #[tokio::test]
    async fn a_garbage_token_is_401_and_not_echoed() {
        let state = state();
        let response = call(&state, "/whoami", Some("Bearer not.a.token")).await;

        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        let problem = problem(response).await;
        assert_eq!(problem["detail"], "token is malformed");
        assert!(!problem.to_string().contains("not.a.token"));
    }

    #[tokio::test]
    async fn an_admin_route_allows_an_admin() {
        let state = state();
        let (token, _) = issuer(&state)
            .issue_access(Uuid::new_v4(), Role::Admin)
            .expect("issue");

        let response = call(&state, "/admin", Some(&format!("Bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn an_admin_route_forbids_a_user() {
        let state = state();
        let (token, _) = issuer(&state)
            .issue_access(Uuid::new_v4(), Role::User)
            .expect("issue");

        let response = call(&state, "/admin", Some(&format!("Bearer {token}"))).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        assert_eq!(
            problem(response).await["type"],
            "urn:problem-type:forbidden"
        );
    }

    #[test]
    fn a_user_may_act_only_on_their_own_resources() {
        let owner = Uuid::new_v4();
        let principal = Principal {
            user_id: owner,
            role: Role::User,
            token_id: Uuid::new_v4(),
        };

        assert!(principal.may_act_on(owner).is_ok());
        assert!(principal.may_act_on(Uuid::new_v4()).is_err());
    }

    #[test]
    fn an_admin_may_act_on_any_resource() {
        let principal = Principal {
            user_id: Uuid::new_v4(),
            role: Role::Admin,
            token_id: Uuid::new_v4(),
        };

        assert!(principal.may_act_on(Uuid::new_v4()).is_ok());
    }

    #[test]
    fn requiring_a_role_answers_403_for_the_wrong_one() {
        let principal = Principal {
            user_id: Uuid::new_v4(),
            role: Role::User,
            token_id: Uuid::new_v4(),
        };

        assert!(principal.require(Role::User).is_ok());
        let error = principal.require(Role::Admin).expect_err("forbidden");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }
}
