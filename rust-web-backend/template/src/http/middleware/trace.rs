//! One span and one metrics sample per request.
//!
//! This is written out rather than delegated to `tower_http::trace::TraceLayer` because the
//! metrics and the span must describe the *same* request: a layer that logs and a separate layer
//! that counts would drift apart the first time one of them was reordered.
//!
//! The span is entered for the whole inner call, so a handler does not have to add the request
//! identifier to its own log lines — it is already a field on the parent span.

use std::{sync::Arc, time::Instant};

use axum::{extract::Request, middleware::Next, response::Response};
use tracing::Instrument;

use crate::observability::{
    metrics::Metrics,
    tracing::{RequestId, request_span},
};

/// Records the request in the metrics registry and emits one completion line.
pub async fn record(metrics: Arc<Metrics>, request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let path = request.uri().path().to_owned();
    let request_id = request
        .extensions()
        .get::<RequestId>()
        .copied()
        .unwrap_or_default();

    let span = request_span(request_id, &method, &path);

    // The guard decrements the in-flight gauge when it is dropped, which includes the case
    // where the response never arrives because the request was cancelled.
    let guard = metrics.request_started();
    let started = Instant::now();

    let response = next.run(request).instrument(span.clone()).await;

    let elapsed = started.elapsed();
    let status = response.status();
    metrics.record_response(status, elapsed);
    drop(guard);

    tracing::info!(
        parent: &span,
        status = status.as_u16(),
        latency_ms = u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX),
        "request completed"
    );

    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::Body, http::StatusCode, middleware, routing::get};
    use tower::ServiceExt;

    fn app(metrics: Arc<Metrics>) -> Router {
        Router::new()
            .route("/ok", get(|| async { StatusCode::NO_CONTENT }))
            .route("/fail", get(|| async { StatusCode::INTERNAL_SERVER_ERROR }))
            .layer(middleware::from_fn(move |request, next| {
                let metrics = Arc::clone(&metrics);
                async move { super::record(metrics, request, next).await }
            }))
    }

    async fn call(app: Router, path: &str) -> Response {
        app.oneshot(
            axum::http::Request::builder()
                .uri(path)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response")
    }

    #[tokio::test]
    async fn every_status_class_is_counted() {
        let metrics = Arc::new(Metrics::new());
        let router = app(Arc::clone(&metrics));

        call(router.clone(), "/ok").await;
        call(router, "/fail").await;

        let rendered = metrics.render();
        assert!(rendered.contains("http_requests_total 2"), "{rendered}");
        assert!(
            rendered.contains("http_responses_total{class=\"2xx\"} 1"),
            "{rendered}"
        );
        assert!(
            rendered.contains("http_responses_total{class=\"5xx\"} 1"),
            "{rendered}"
        );
        assert_eq!(metrics.in_flight(), 0);
    }
}
