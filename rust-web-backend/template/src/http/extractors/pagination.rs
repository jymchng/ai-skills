//! Offset pagination with a hard ceiling.
//!
//! Shape: `?limit=50&offset=100`. Offset pagination is the right default here — it supports
//! jumping to a page, the query is one index scan, and the `users` table is small enough that
//! the classic weakness (rows shifting between pages while a client walks them) is a cosmetic
//! problem rather than a correctness one. A cursor belongs on a table that is appended to while
//! it is being read; this template documents the trade-off in `references/database.md` rather
//! than pretending one scheme fits both.
//!
//! `limit` is **rejected** above [`MAX_PAGE_SIZE`] rather than silently clamped. A caller asking
//! for 10 000 rows has a pagination bug; answering with 100 rows teaches them nothing, and the
//! client cannot tell the response apart from the one it asked for.

use axum::{
    extract::{FromRequestParts, Query},
    http::request::Parts,
};
use serde::Deserialize;

use crate::errors::{ApplicationError, FieldError};

/// Page size used when the client does not ask for one.
pub const DEFAULT_PAGE_SIZE: u32 = 20;

/// Largest page a client may request.
pub const MAX_PAGE_SIZE: u32 = 100;

/// Validated `limit` and `offset`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pagination {
    limit: u32,
    offset: u64,
}

/// Raw query parameters, before validation.
#[derive(Debug, Deserialize)]
struct QueryParams {
    limit: Option<u32>,
    offset: Option<u64>,
}

impl Pagination {
    /// Validates a page request.
    pub fn new(limit: u32, offset: u64) -> Result<Self, ApplicationError> {
        let mut errors = Vec::new();

        if limit == 0 {
            errors.push(FieldError::new(
                "limit",
                "out_of_range",
                "limit must be at least 1",
            ));
        } else if limit > MAX_PAGE_SIZE {
            errors.push(FieldError::new(
                "limit",
                "out_of_range",
                format!("limit must be at most {MAX_PAGE_SIZE}"),
            ));
        }

        if !errors.is_empty() {
            return Err(ApplicationError::validation(errors));
        }

        Ok(Self { limit, offset })
    }

    /// Rows to return.
    pub fn limit(&self) -> u32 {
        self.limit
    }

    /// Rows to skip.
    pub fn offset(&self) -> u64 {
        self.offset
    }

    /// `LIMIT` as the type `sqlx` binds.
    pub fn sql_limit(&self) -> i64 {
        i64::from(self.limit)
    }

    /// `OFFSET` as the type `sqlx` binds.
    ///
    /// Saturates rather than wrapping: an offset beyond `i64::MAX` is a client bug that should
    /// return an empty page, not a negative offset the database rejects with a 500.
    pub fn sql_offset(&self) -> i64 {
        i64::try_from(self.offset).unwrap_or(i64::MAX)
    }
}

impl Default for Pagination {
    fn default() -> Self {
        Self {
            limit: DEFAULT_PAGE_SIZE,
            offset: 0,
        }
    }
}

impl<S> FromRequestParts<S> for Pagination
where
    S: Send + Sync,
{
    type Rejection = ApplicationError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let Query(params) = Query::<QueryParams>::try_from_uri(&parts.uri).map_err(|_| {
            // The rejection text is not reused: it repeats the query string, which may contain a
            // search term the client did not mean to publish to its own logs via an error body.
            ApplicationError::validation(vec![FieldError::new(
                "query",
                "malformed_query",
                "query parameters could not be parsed as a page request",
            )])
        })?;

        Self::new(
            params.limit.unwrap_or(DEFAULT_PAGE_SIZE),
            params.offset.unwrap_or(0),
        )
    }
}

#[cfg(test)]
mod tests {
    use axum::{Router, body::Body, http::StatusCode, routing::get};
    use tower::ServiceExt;

    use super::*;

    async fn page(pagination: Pagination) -> String {
        format!("{}:{}", pagination.limit(), pagination.offset())
    }

    fn app() -> Router {
        Router::new().route("/", get(page))
    }

    async fn body_of(query: &str) -> (StatusCode, String) {
        let response = app()
            .oneshot(
                axum::http::Request::builder()
                    .uri(format!("/{query}"))
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .expect("body");
        (status, String::from_utf8(bytes.to_vec()).expect("utf-8"))
    }

    #[tokio::test]
    async fn absent_parameters_use_the_defaults() {
        assert_eq!(body_of("").await, (StatusCode::OK, "20:0".to_owned()));
    }

    #[tokio::test]
    async fn explicit_parameters_are_honoured() {
        assert_eq!(
            body_of("?limit=5&offset=10").await,
            (StatusCode::OK, "5:10".to_owned())
        );
    }

    #[tokio::test]
    async fn a_page_size_above_the_ceiling_is_rejected() {
        let (status, body) = body_of("?limit=101").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(body.contains("limit must be at most 100"), "{body}");
    }

    #[tokio::test]
    async fn a_zero_page_size_is_rejected() {
        let (status, body) = body_of("?limit=0").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(body.contains("limit must be at least 1"), "{body}");
    }

    #[tokio::test]
    async fn a_non_numeric_limit_is_rejected_rather_than_ignored() {
        let (status, _) = body_of("?limit=lots").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[test]
    fn offsets_beyond_i64_saturate() {
        let pagination = Pagination::new(10, u64::MAX).expect("valid");
        assert_eq!(pagination.sql_offset(), i64::MAX);
    }
}
