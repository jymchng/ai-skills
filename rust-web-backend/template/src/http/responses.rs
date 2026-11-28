//! Response construction, so no handler has to remember a status code or a header name.
//!
//! Two shapes cover the whole API:
//!
//! - a single resource, returned as JSON with `200`, `201` plus `Location`, or `204`;
//! - a [`Collection`], which carries the page of items *and* the metadata a client needs to walk
//!   it. Returning a bare JSON array would force the client to infer the page size from the
//!   array length, which breaks exactly when a page is the last one.

use axum::{
    Json,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;

use crate::{errors::ApplicationError, http::extractors::pagination::Pagination};

/// `200 OK` with a JSON body.
pub fn ok<T: Serialize>(body: T) -> Response {
    (StatusCode::OK, Json(body)).into_response()
}

/// `202 Accepted`, for work the client cannot wait for.
pub fn accepted() -> Response {
    StatusCode::ACCEPTED.into_response()
}

/// `204 No Content`.
pub fn no_content() -> Response {
    StatusCode::NO_CONTENT.into_response()
}

/// `201 Created` with a `Location` header pointing at the new resource.
///
/// The location is built by the caller, usually from the id the database assigned. It is
/// validated here rather than in every handler: a value that cannot be a header is a bug in the
/// handler, and answering `500` is the honest outcome — returning the body without the header
/// would leave a client that follows `Location` broken in a way nothing reports.
pub fn created<T: Serialize>(location: impl AsRef<str>, body: T) -> Response {
    let location = location.as_ref();

    match HeaderValue::from_str(location) {
        Ok(value) => (StatusCode::CREATED, [(header::LOCATION, value)], Json(body)).into_response(),
        Err(_) => ApplicationError::internal(anyhow::anyhow!(
            "handler produced an invalid Location header: {location:?}"
        ))
        .into_response(),
    }
}

/// Metadata describing one page of a collection.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct PageMeta {
    /// Rows requested (after validation).
    pub limit: u32,
    /// Rows skipped.
    pub offset: u64,
    /// Total rows matching the query, ignoring pagination.
    pub total: u64,
    /// Whether another page exists after this one.
    pub has_more: bool,
}

/// A page of items plus the metadata needed to request the next one.
#[derive(Debug, Clone, Serialize)]
pub struct Collection<T> {
    /// The rows in this page.
    pub items: Vec<T>,
    /// How this page relates to the whole result set.
    pub page: PageMeta,
}

impl<T> Collection<T> {
    /// Builds a page from the rows it contains, the request that produced it and the total.
    pub fn new(items: Vec<T>, pagination: Pagination, total: u64) -> Self {
        let returned = u64::try_from(items.len()).unwrap_or(u64::MAX);
        let has_more = pagination.offset().saturating_add(returned) < total;

        Self {
            items,
            page: PageMeta {
                limit: pagination.limit(),
                offset: pagination.offset(),
                total,
                has_more,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn json_of(response: Response) -> serde_json::Value {
        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .expect("body");
        serde_json::from_slice(&bytes).expect("json")
    }

    #[tokio::test]
    async fn created_sets_the_location_header() {
        let response = created("/api/v1/users/42", serde_json::json!({ "id": 42 }));
        assert_eq!(response.status(), StatusCode::CREATED);
        assert_eq!(
            response
                .headers()
                .get(header::LOCATION)
                .and_then(|value| value.to_str().ok()),
            Some("/api/v1/users/42")
        );
    }

    #[tokio::test]
    async fn an_unencodable_location_is_a_500_problem_and_not_a_silent_success() {
        let response = created("/bad\nlocation", serde_json::json!({}));
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(json_of(response).await["type"], "urn:problem-type:internal");
    }

    #[tokio::test]
    async fn no_content_has_no_body() {
        let response = no_content();
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
        let bytes = axum::body::to_bytes(response.into_body(), 16)
            .await
            .expect("body");
        assert!(bytes.is_empty());
    }

    #[test]
    fn has_more_is_false_on_the_last_page() {
        let pagination = Pagination::new(2, 2).expect("valid");
        let collection = Collection::new(vec![1, 2], pagination, 4);
        assert!(!collection.page.has_more);
        assert_eq!(collection.page.total, 4);
    }

    #[test]
    fn has_more_is_true_when_rows_remain() {
        let pagination = Pagination::new(2, 0).expect("valid");
        let collection = Collection::new(vec![1, 2], pagination, 5);
        assert!(collection.page.has_more);
    }

    #[test]
    fn a_short_final_page_still_reports_its_position() {
        let pagination = Pagination::new(50, 100).expect("valid");
        let collection = Collection::new(vec![1], pagination, 101);
        assert_eq!(collection.page.limit, 50);
        assert_eq!(collection.page.offset, 100);
        assert!(!collection.page.has_more);
    }
}
