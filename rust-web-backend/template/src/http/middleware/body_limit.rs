//! Rejects an oversized request body from its declared length.
//!
//! Two checks, deliberately in this order:
//!
//! 1. This one, which reads `Content-Length` and answers with a problem document. It costs a
//!    header parse and rejects before a byte of the body is read.
//! 2. `tower_http::limit::RequestBodyLimitLayer`, mounted just inside it, which counts bytes as
//!    they stream and answers with an empty `413`. That is the backstop for a chunked body or a
//!    client that lies about its length; it is the case a JSON client never produces, so its
//!    bodiless response is the acceptable one.
//!
//! Rejecting on the declared length only is not enough on its own — the header is advisory —
//! and relying on the streaming cap alone would give well-behaved clients a response they cannot
//! parse.

use axum::{extract::Request, http::header::CONTENT_LENGTH, middleware::Next, response::Response};

use crate::errors::ApplicationError;

/// Answers `413` when the declared body length exceeds `max_bytes`.
pub async fn reject_oversized(max_bytes: usize, request: Request, next: Next) -> Response {
    let declared = request
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<usize>().ok());

    if let Some(declared) = declared {
        if declared > max_bytes {
            tracing::debug!(
                declared,
                max_bytes,
                "rejecting a request whose declared body exceeds the limit"
            );
            return ApplicationError::PayloadTooLarge {
                max_bytes: Some(max_bytes),
            }
            .into_response();
        }
    }

    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::Body, http::StatusCode, middleware, routing::post};
    use tower::ServiceExt;

    async fn echo(body: String) -> String {
        body
    }

    fn app(max_bytes: usize) -> Router {
        Router::new()
            .route("/", post(echo))
            .layer(middleware::from_fn(move |request, next| async move {
                super::reject_oversized(max_bytes, request, next).await
            }))
    }

    fn request(declared: usize) -> axum::http::Request<Body> {
        axum::http::Request::builder()
            .method("POST")
            .header("content-length", declared.to_string())
            .body(Body::from("x".repeat(declared)))
            .expect("request")
    }

    #[tokio::test]
    async fn a_declared_length_over_the_limit_is_413() {
        let response = app(8).oneshot(request(9)).await.expect("response");

        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let body = axum::body::to_bytes(response.into_body(), 8_192)
            .await
            .expect("body");
        let parsed: serde_json::Value = serde_json::from_slice(&body).expect("json");
        assert_eq!(parsed["type"], "urn:problem-type:payload-too-large");
    }

    #[tokio::test]
    async fn a_body_within_the_limit_reaches_the_handler() {
        let response = app(8).oneshot(request(8)).await.expect("response");
        assert_eq!(response.status(), StatusCode::OK);
    }
}
