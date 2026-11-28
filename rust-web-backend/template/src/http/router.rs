//! Route table assembly.
//!
//! One place decides what is mounted and in what order. Feature modules export a `routes()`
//! function returning their own [`Router`]; this file composes them, so "which endpoints exist"
//! is answerable by reading a single screen.
//!
//! | Path | Auth | Purpose |
//! |---|---|---|
//! | `GET /health/live` | none | liveness probe: touches no dependency |
//! | `GET /health/ready` | none | readiness probe: probes PostgreSQL, `503` when it is down |
//! | `GET /metrics` | none | Prometheus exposition (restrict at the network layer) |
//! | `GET /api/v1` | none | service identity and version |
//! | `POST /api/v1/auth/register` | none | create an account |
//! | `POST /api/v1/auth/login` | none | exchange credentials for a token pair |
//! | `POST /api/v1/auth/refresh` | refresh token in the body | rotate a token pair |
//! | `POST /api/v1/auth/logout` | refresh token in the body | revoke the rotation family |
//! | `GET /api/v1/auth/me` | bearer access token | the caller's own account |
//! | `GET /api/v1/users` | bearer `admin` | one page of accounts |
//! | `POST /api/v1/users` | bearer `admin` | create an account with an explicit role |
//! | `GET /api/v1/users/{id}` | bearer, self or `admin` | one account |
//! | `PATCH /api/v1/users/{id}` | bearer, self or `admin` | update an account |
//! | `DELETE /api/v1/users/{id}` | bearer, self or `admin` | delete an account |
//!
//! Operational endpoints sit outside `/api/v1` and outside authentication on purpose: an
//! orchestrator must be able to probe a process before it can authenticate, and a readiness
//! probe that needs a token is a readiness probe that fails during an auth outage.
//!
//! The layers applied at the bottom of [`build`] are described, in the order they run, in
//! [`crate::http::middleware`].

use std::{any::Any, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::State,
    http::{Method, Uri},
    middleware,
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Serialize;
use tower_http::{
    catch_panic::CatchPanicLayer, compression::CompressionLayer, limit::RequestBodyLimitLayer,
};

use crate::{
    errors::ApplicationError,
    http::{
        health,
        middleware::{body_limit, cors, rate_limit, request_id, timeout, trace},
        responses,
    },
    modules::{auth, users},
    state::AppState,
};

/// Builds the application router with state attached.
///
/// Infallible by design: everything that can be rejected (an unparseable origin, an impossible
/// page size) is rejected by [`crate::config::Settings::validate`] before this runs, so a router
/// that exists is a router that can serve.
pub fn build(state: &AppState) -> Router {
    let settings = state.settings();
    let limiter = Arc::new(rate_limit::RateLimiter::new(
        settings.http.rate_limit_per_minute,
    ));
    let metrics = state.metrics_arc();
    let budget = Duration::from_secs(settings.http.request_timeout_s);
    let max_body_bytes = settings.http.max_body_bytes;

    // `/api/v1` is throttled; the operational endpoints are not. A probe that gets a `429`
    // would take the instance out of rotation for the wrong reason.
    let api = Router::new()
        .route("/", get(index))
        .nest("/auth", auth::routes())
        .merge(users::routes())
        .layer(middleware::from_fn(move |request, next| {
            let limiter = Arc::clone(&limiter);
            async move { rate_limit::enforce(limiter, request, next).await }
        }));

    let router = Router::new()
        .route("/health/live", get(health::live))
        .route("/health/ready", get(health::ready))
        .route("/metrics", get(health::metrics))
        .nest("/api/v1", api)
        .fallback(not_found)
        .with_state(state.clone());

    // Applied innermost first. The resulting per-request order, outermost first, is the table in
    // `crate::http::middleware`.
    let router = router.layer(middleware::from_fn(move |request, next| async move {
        timeout::enforce(budget, request, next).await
    }));
    let router = router.layer(RequestBodyLimitLayer::new(max_body_bytes));
    let router = router.layer(middleware::from_fn(move |request, next| async move {
        body_limit::reject_oversized(max_body_bytes, request, next).await
    }));
    let router = match cors::layer(settings) {
        Some(layer) => router.layer(layer),
        None => router,
    };
    let router = router.layer(CompressionLayer::new());
    let router = router.layer(middleware::from_fn(move |request, next| {
        let metrics = Arc::clone(&metrics);
        async move { trace::record(metrics, request, next).await }
    }));
    let router = router.layer(CatchPanicLayer::custom(panic_response));

    router.layer(middleware::from_fn(request_id::assign))
}

/// Service identity, so a caller can confirm which build answered.
#[derive(Debug, Serialize)]
struct ApiIndex {
    name: &'static str,
    version: &'static str,
    environment: String,
    liveness: &'static str,
    readiness: &'static str,
}

/// `GET /api/v1`.
///
/// Not a health check and not a substitute for one: it reports what this process is, not whether
/// it can serve traffic.
async fn index(State(state): State<AppState>) -> Response {
    responses::ok(ApiIndex {
        name: env!("CARGO_PKG_NAME"),
        version: env!("CARGO_PKG_VERSION"),
        environment: state.settings().environment.to_string(),
        liveness: "/health/live",
        readiness: "/health/ready",
    })
}

/// Every unmatched request, as a problem document rather than axum's plain-text default.
async fn not_found(method: Method, uri: Uri) -> Response {
    tracing::debug!(
        %method,
        path = uri.path(),
        "no route matches this request"
    );
    ApplicationError::NotFound { resource: "route" }.into_response()
}

/// Turns a handler panic into a `500` problem document.
///
/// The payload is logged and never returned. `CatchPanicLayer` is mounted outside the tracing
/// layer, so the request is still counted and its span still closes.
fn panic_response(panic: Box<dyn Any + Send + 'static>) -> Response {
    let payload = panic
        .downcast_ref::<&'static str>()
        .map(|message| (*message).to_owned())
        .or_else(|| panic.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "<non-string panic payload>".to_owned());

    tracing::error!(%payload, "handler panicked");

    ApplicationError::internal(anyhow::anyhow!("handler panicked")).into_response()
}

#[cfg(test)]
mod tests {
    use std::{sync::Arc, time::Instant};

    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use tower::ServiceExt;

    use super::*;
    use crate::{bootstrap::Dependencies, config::Settings, observability::metrics::Metrics};

    /// State backed by a pool that never connects: these tests exercise the router, not the
    /// database, and a lazy pool keeps them independent of one.
    fn state() -> AppState {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy("postgres://user:password@127.0.0.1:5432/test")
            .expect("lazy pool");

        AppState::new(
            Arc::new(Settings::default()),
            Dependencies {
                database: pool,
                metrics: Arc::new(Metrics::new()),
                started_at: Instant::now(),
            },
        )
    }

    async fn get(uri: &str) -> Response {
        build(&state())
            .oneshot(
                Request::builder()
                    .uri(uri)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response")
    }

    #[tokio::test]
    async fn liveness_does_not_need_the_database() {
        let response = get("/health/live").await;
        assert_eq!(response.status(), StatusCode::OK);
        assert!(response.headers().contains_key("x-request-id"));
    }

    #[tokio::test]
    async fn the_api_index_reports_the_build() {
        let response = get("/api/v1").await;
        assert_eq!(response.status(), StatusCode::OK);

        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .expect("body");
        let parsed: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
        assert_eq!(parsed["version"], env!("CARGO_PKG_VERSION"));
    }

    #[tokio::test]
    async fn an_unknown_route_is_a_404_problem_document() {
        let response = get("/nope").await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            response
                .headers()
                .get("content-type")
                .and_then(|value| value.to_str().ok()),
            Some("application/problem+json")
        );
    }

    #[tokio::test]
    async fn the_operational_endpoints_are_not_throttled() {
        // One router, so one limiter: the default allowance is 120 requests per minute, and a
        // probe well past that must still be answered. A probe that receives `429` would take
        // the instance out of rotation for the wrong reason.
        let router = build(&state());

        for _ in 0..150 {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .uri("/health/live")
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(response.status(), StatusCode::OK);
        }
    }

    #[tokio::test]
    async fn a_wide_request_body_is_rejected_before_the_handler() {
        let response = build(&state())
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1")
                    .header("content-length", "1048577")
                    .body(Body::from("x".repeat(16)))
                    .expect("request"),
            )
            .await
            .expect("response");

        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
    }
}
