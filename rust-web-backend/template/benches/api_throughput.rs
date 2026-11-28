//! Router throughput for one representative endpoint.
//!
//! The benchmark drives the real [`axum::Router`] — every layer, every extractor — through
//! `tower::ServiceExt::oneshot`, which is the same entry point the integration tests use. What it
//! deliberately does not do is bind a socket or contact PostgreSQL:
//!
//! - a socket measures the kernel and the client as much as the service, and the number stops
//!   being comparable between machines;
//! - a database-backed endpoint (login, for instance) would need `DATABASE_URL`, so the benchmark
//!   would fail — not skip — on a fresh clone, which is how benchmarks stop being run at all.
//!
//! The pool is lazy and unreachable: `/health/live` and the API index touch no dependency, so a
//! pooled connection is never requested. If either handler ever starts querying, the benchmark
//! will fail rather than silently measure a timeout.

use std::sync::Arc;
use std::time::Instant;

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use criterion::{BatchSize, Criterion, black_box, criterion_group, criterion_main};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;

use {{crate_name}}::{
    bootstrap::Dependencies,
    config::{Environment, Secret, Settings},
    http::router,
    observability::metrics::Metrics,
    state::AppState,
};

/// Nothing listens here; the pool is never asked for a connection either.
const UNREACHABLE_DATABASE: &str = "postgres://nobody:nobody@127.0.0.1:1/unconfigured";

/// The application under measurement.
fn application() -> (Router, tokio::runtime::Runtime) {
    let mut settings = Settings::default();
    settings.environment = Environment::Development;
    settings.database.url = Secret::new(UNREACHABLE_DATABASE);
    settings.auth.jwt_secret = Secret::new("benchmark-signing-key-not-a-real-secret");
    // A benchmark issues hundreds of thousands of requests through one router, and the limiter is
    // mounted on `/api/v1`. Leaving the production limit in place would measure the limiter's
    // 429 path for all but the first 120 requests.
    settings.http.rate_limit_per_minute = u32::MAX;

    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect_lazy(UNREACHABLE_DATABASE)
        .expect("a syntactically valid URL for a lazy pool");

    let state = AppState::new(
        Arc::new(settings),
        Dependencies {
            database: pool,
            metrics: Arc::new(Metrics::new()),
            started_at: Instant::now(),
        },
    );

    // A current-thread runtime: the handlers under test never await the network, and a
    // multi-threaded runtime would put scheduler noise into a single-request measurement.
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("a current-thread runtime");

    (router::build(&state), runtime)
}

/// `GET /health/live`: the router's floor cost.
///
/// This is the request an orchestrator sends constantly, so it is the one whose cost should be
/// near zero. Request construction happens in the setup phase of `iter_batched`, so the numbers
/// describe the service and not the benchmark's own allocations.
fn liveness(c: &mut Criterion) {
    let (router, runtime) = application();

    let mut group = c.benchmark_group("router");
    group.bench_function("get_health_live", |bencher| {
        bencher.iter_batched(
            || {
                Request::builder()
                    .uri("/health/live")
                    .body(Body::empty())
                    .expect("a well-formed request")
            },
            |request| {
                let response = runtime
                    .block_on(router.clone().oneshot(request))
                    .expect("the router is infallible");
                black_box(response.status())
            },
            BatchSize::SmallInput,
        );
    });
    group.finish();
}

/// `GET /api/v1`: routing plus JSON serialisation, still without a dependency.
fn api_index(c: &mut Criterion) {
    let (router, runtime) = application();

    let mut group = c.benchmark_group("router");
    group.bench_function("get_api_index", |bencher| {
        bencher.iter_batched(
            || {
                Request::builder()
                    .uri("/api/v1")
                    .body(Body::empty())
                    .expect("a well-formed request")
            },
            |request| {
                let response = runtime
                    .block_on(router.clone().oneshot(request))
                    .expect("the router is infallible");
                assert_eq!(
                    response.status(),
                    StatusCode::OK,
                    "the index must stay reachable; a benchmark that measures a rejection is a \
                     benchmark that measures the wrong thing"
                );
                black_box(response.status())
            },
            BatchSize::SmallInput,
        );
    });
    group.finish();
}

criterion_group!(benches, liveness, api_index);
criterion_main!(benches);
