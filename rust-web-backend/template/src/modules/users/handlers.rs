//! HTTP handlers for `/api/v1/users`.
//!
//! Thin by construction: extract, delegate, shape. Every decision — who may do this, whether it
//! is allowed by current state, how a password is hashed — is in [`super::service`] or
//! [`super::dto`], so a route cannot grow its own policy. What is left here is the part that is
//! genuinely about HTTP: where the id comes from, which status code a success produces, and which
//! header points at the new resource.

use axum::{
    extract::{Path, State},
    response::Response,
};
use uuid::Uuid;

use crate::{
    errors::ApplicationError,
    http::{
        extractors::{Pagination, ValidatedJson},
        responses,
    },
    modules::auth::AuthUser,
    state::AppState,
};

use super::{
    dto::{CreateUserRequest, UpdateUserRequest},
    errors,
    service::UsersService,
};

/// `GET /api/v1/users?limit=&offset=`
///
/// Admin-only, and paginated with the extractor that rejects `limit` above the ceiling instead of
/// clamping it: a client that asks for 10 000 rows has a bug, and silently returning 100 hides it.
pub async fn list(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
    pagination: Pagination,
) -> Result<Response, ApplicationError> {
    let page = UsersService::new(&state)
        .list(&principal, pagination)
        .await?;

    Ok(responses::ok(page))
}

/// `POST /api/v1/users`
///
/// Answers `201` with a `Location` header pointing at the account, which is why the handler needs
/// the projection the service returned and not just "created".
pub async fn create(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
    ValidatedJson(request): ValidatedJson<CreateUserRequest>,
) -> Result<Response, ApplicationError> {
    let user = UsersService::new(&state)
        .create(&principal, request)
        .await?;

    Ok(responses::created(
        format!("/api/v1/users/{}", user.id),
        user,
    ))
}

/// `GET /api/v1/users/{id}`
pub async fn get(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
    Path(id): Path<String>,
) -> Result<Response, ApplicationError> {
    let user = UsersService::new(&state)
        .get(&principal, parse_id(&id)?)
        .await?;

    Ok(responses::ok(user))
}

/// `PATCH /api/v1/users/{id}`
///
/// The body extractor runs after the path, so a malformed id is answered without reading a body.
pub async fn update(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
    Path(id): Path<String>,
    ValidatedJson(request): ValidatedJson<UpdateUserRequest>,
) -> Result<Response, ApplicationError> {
    let user = UsersService::new(&state)
        .update(&principal, parse_id(&id)?, request)
        .await?;

    Ok(responses::ok(user))
}

/// `DELETE /api/v1/users/{id}`
///
/// `204`, with no body: the client asked for the absence of the resource and got it.
pub async fn delete(
    State(state): State<AppState>,
    AuthUser(principal): AuthUser,
    Path(id): Path<String>,
) -> Result<Response, ApplicationError> {
    UsersService::new(&state)
        .delete(&principal, parse_id(&id)?)
        .await?;

    Ok(responses::no_content())
}

/// Parses a path id, answering `404` for anything that cannot name a row.
///
/// Deliberately not axum's `Path<Uuid>`: its rejection is a plain-text body, and the API contract
/// is that every failure is a problem document. `404` rather than `400` because a value that
/// cannot name an existing account and a value that names none are the same answer to "does this
/// exist".
fn parse_id(raw: &str) -> Result<Uuid, ApplicationError> {
    Uuid::parse_str(raw).map_err(|_| errors::user_not_found())
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;

    use super::*;

    #[test]
    fn a_uuid_path_parses() {
        let id = Uuid::new_v4();
        assert_eq!(parse_id(&id.to_string()).expect("uuid"), id);
    }

    #[test]
    fn a_non_uuid_path_is_404_and_not_a_server_error() {
        let error = parse_id("not-a-uuid").expect_err("not a uuid");
        assert_eq!(error.status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn the_empty_path_is_404() {
        assert_eq!(
            parse_id("").expect_err("empty").status(),
            StatusCode::NOT_FOUND
        );
    }
}
