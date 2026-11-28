//! HTTP handlers for `/api/v1/auth`.
//!
//! Thin on purpose: validate, call the service, shape the response. Every decision lives in
//! [`super::service`], so an endpoint cannot invent its own policy.

use axum::{Json, extract::State, response::Response};

use crate::{
    errors::ApplicationError,
    http::{extractors::ValidatedJson, responses},
    state::AppState,
};

use super::{
    dto::{LoginRequest, RefreshRequest, RegisterRequest},
    principal::AuthUser,
    service::AuthService,
};

/// `POST /api/v1/auth/register`
///
/// Answers `201` with a `Location` header pointing at the new account. The response body is the
/// public projection, so the password hash cannot be returned even by mistake.
pub async fn register(
    State(state): State<AppState>,
    ValidatedJson(request): ValidatedJson<RegisterRequest>,
) -> Result<Response, ApplicationError> {
    let user = AuthService::new(&state).register(request).await?;
    Ok(responses::created(
        format!("/api/v1/users/{}", user.id),
        user,
    ))
}

/// `POST /api/v1/auth/login`
///
/// Answers `200` with an access/refresh pair. `401` for any credential failure, `403` for a
/// disabled account, and neither says which address exists.
pub async fn login(
    State(state): State<AppState>,
    ValidatedJson(request): ValidatedJson<LoginRequest>,
) -> Result<Response, ApplicationError> {
    let pair = AuthService::new(&state).login(request).await?;
    Ok(responses::ok(pair))
}

/// `POST /api/v1/auth/refresh`
///
/// Rotates: the presented token is revoked and a new pair is issued. Presenting an already-used
/// token revokes the whole family and answers `401`.
pub async fn refresh(
    State(state): State<AppState>,
    ValidatedJson(request): ValidatedJson<RefreshRequest>,
) -> Result<Response, ApplicationError> {
    let pair = AuthService::new(&state)
        .refresh(&request.refresh_token)
        .await?;
    Ok(responses::ok(pair))
}

/// `POST /api/v1/auth/logout`
///
/// Revokes every token in the presented refresh token's rotation family and answers `204`.
pub async fn logout(
    State(state): State<AppState>,
    ValidatedJson(request): ValidatedJson<RefreshRequest>,
) -> Result<Response, ApplicationError> {
    AuthService::new(&state)
        .logout(&request.refresh_token)
        .await?;
    Ok(responses::no_content())
}

/// `GET /api/v1/auth/me`
///
/// The authenticated caller's own account. Demonstrates the whole chain end to end: bearer token,
/// signature and claim validation, principal, database read, DTO projection.
pub async fn me(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
) -> Result<Json<super::dto::UserResponse>, ApplicationError> {
    let profile = AuthService::new(&state)
        .profile(principal.user_id())
        .await?;
    Ok(Json(profile))
}
