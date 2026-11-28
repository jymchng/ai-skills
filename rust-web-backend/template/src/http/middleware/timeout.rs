//! A wall-clock budget for every request.
//!
//! `tower_http::timeout::TimeoutLayer` is not used because it answers with an empty `408`: every
//! failure in this service is a problem document, and a client that gets a bodiless timeout has
//! nothing to log or report. Wiring `tokio::time::timeout` here keeps the body consistent.
//!
//! Dropping the inner future cancels the handler at its next `.await`, which is the strongest
//! cancellation guarantee available without aborting a task mid-instruction. The connection
//! itself is not closed, so the client still receives the problem document.

use std::time::Duration;

use axum::{extract::Request, middleware::Next, response::Response};

use crate::errors::ApplicationError;

/// Fails the request with `504` once `budget` elapses.
pub async fn enforce(budget: Duration, request: Request, next: Next) -> Response {
    match tokio::time::timeout(budget, next.run(request)).await {
        Ok(response) => response,
        Err(_) => {
            tracing::warn!(
                budget_ms = u64::try_from(budget.as_millis()).unwrap_or(u64::MAX),
                "request exceeded its time budget"
            );
            ApplicationError::Timeout {
                budget_s: budget.as_secs(),
            }
            .into_response()
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::Body, http::StatusCode, middleware, routing::get};
    use tower::ServiceExt;

    fn app(budget: Duration) -> Router {
        Router::new()
            .route(
                "/slow",
                get(|| async {
                    tokio::time::sleep(Duration::from_secs(30)).await;
                    "done"
                }),
            )
            .route("/fast", get(|| async { "done" }))
            .layer(middleware::from_fn(move |request, next| async move {
                super::enforce(budget, request, next).await
            }))
    }

    async fn call(router: Router, path: &str) -> Response {
        router
            .oneshot(
                axum::http::Request::builder()
                    .uri(path)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response")
    }

    #[tokio::test]
    async fn a_slow_handler_is_cut_off_with_a_problem_document() {
        let response = call(app(Duration::from_millis(50)), "/slow").await;
        assert_eq!(response.status(), StatusCode::GATEWAY_TIMEOUT);

        let body = axum::body::to_bytes(response.into_body(), 8_192)
            .await
            .expect("body");
        let parsed: serde_json::Value = serde_json::from_slice(&body).expect("json");
        assert_eq!(parsed["type"], "urn:problem-type:timeout");
        assert_eq!(parsed["status"], 504);
    }

    #[tokio::test]
    async fn a_fast_handler_is_untouched() {
        let response = call(app(Duration::from_secs(5)), "/fast").await;
        assert_eq!(response.status(), StatusCode::OK);
    }
}
