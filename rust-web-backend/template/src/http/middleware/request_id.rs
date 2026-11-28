//! Request correlation: accept, validate, generate and echo the request identifier.
//!
//! One pass over the request does all four things, because they have to agree:
//!
//! - An inbound `x-request-id` is honoured **only** when it parses as a UUID. Anything else is
//!   replaced, so a caller cannot inject newlines into structured logs, forge another request's
//!   identifier, or smuggle a path into an error report.
//! - A value that is honoured is re-emitted in canonical hyphenated form, never echoed byte for
//!   byte: two callers sending the same UUID must produce the same log correlation.
//! - The identifier is placed in the request extensions, which is how [`trace`] puts it in the
//!   span and how handlers reach it.
//! - The response carries the same identifier, so a client can quote it in a bug report.
//!
//! [`trace`]: super::trace

use axum::{extract::Request, http::HeaderValue, middleware::Next, response::Response};

use crate::observability::tracing::{RequestId, request_id_header};

/// Assigns a [`RequestId`] to the request and echoes it on the response.
pub async fn assign(mut request: Request, next: Next) -> Response {
    let header = request_id_header();

    let inbound = request
        .headers()
        .get(&header)
        .and_then(|value| value.to_str().ok())
        .and_then(RequestId::from_header);

    let request_id = match inbound {
        Some(id) => id,
        None => {
            // Only worth a debug line: an over-eager proxy adding a non-UUID header is common
            // and harmless, and the log line cannot carry the rejected value verbatim.
            if request.headers().contains_key(&header) {
                tracing::debug!("discarding an inbound x-request-id that is not a UUID");
            }
            RequestId::new()
        },
    };

    // `RequestId` renders as a UUID, which is always a valid header value; the fallible branch
    // is unreachable rather than impossible, so it is ignored instead of panicking.
    if let Ok(value) = HeaderValue::from_str(&request_id.to_string()) {
        request.headers_mut().insert(header.clone(), value);
    }

    request.extensions_mut().insert(request_id);

    let mut response = next.run(request).await;

    if let Ok(value) = HeaderValue::from_str(&request_id.to_string()) {
        response.headers_mut().insert(header, value);
    }

    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::Body, http::StatusCode, middleware, routing::get};
    use tower::ServiceExt;

    /// Handler that reports the identifier the middleware installed.
    async fn echo(request: Request) -> String {
        request
            .extensions()
            .get::<RequestId>()
            .map(ToString::to_string)
            .unwrap_or_else(|| "missing".to_owned())
    }

    fn app() -> Router {
        Router::new()
            .route("/", get(echo))
            .layer(middleware::from_fn(super::assign))
    }

    async fn body_of(response: Response) -> String {
        let bytes = axum::body::to_bytes(response.into_body(), 4_096)
            .await
            .expect("body");
        String::from_utf8(bytes.to_vec()).expect("utf-8")
    }

    #[tokio::test]
    async fn a_missing_identifier_is_generated_and_echoed() {
        let response = app()
            .oneshot(Request::new(Body::empty()))
            .await
            .expect("response");

        assert_eq!(response.status(), StatusCode::OK);
        let header = response
            .headers()
            .get(request_id_header())
            .expect("header")
            .to_str()
            .expect("ascii")
            .to_owned();

        assert!(RequestId::from_header(&header).is_some());
        assert_eq!(body_of(response).await, header);
    }

    #[tokio::test]
    async fn a_valid_identifier_is_honoured() {
        let id = RequestId::new();
        let request = Request::builder()
            .header("x-request-id", id.to_string())
            .body(Body::empty())
            .expect("request");

        let response = app().oneshot(request).await.expect("response");

        assert_eq!(
            response
                .headers()
                .get(request_id_header())
                .and_then(|value| value.to_str().ok()),
            Some(id.to_string().as_str())
        );
    }

    #[tokio::test]
    async fn a_hostile_identifier_is_replaced_not_echoed() {
        let request = Request::builder()
            .header("x-request-id", "../../etc/passwd")
            .body(Body::empty())
            .expect("request");

        let response = app().oneshot(request).await.expect("response");
        let echoed = response
            .headers()
            .get(request_id_header())
            .and_then(|value| value.to_str().ok())
            .expect("header")
            .to_owned();

        assert_ne!(echoed, "../../etc/passwd");
        assert!(RequestId::from_header(&echoed).is_some());
    }
}
