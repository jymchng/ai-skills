//! Operational endpoints: liveness, readiness, metrics and the API index.
//!
//! The distinction under test is the one that decides whether a container is restarted: liveness
//! must answer without touching a dependency, and readiness must answer `503` when the database
//! is gone. Both are asserted here without a database, which is the only way to prove the first
//! one honestly.

mod common;

use axum::http::StatusCode;

use {{crate_name}}::errors::problem_type;

#[tokio::test]
async fn liveness_answers_while_the_database_is_unreachable() {
    let app = common::TestApp::without_database();

    let response = app.get("/health/live").await;

    assert_eq!(response.status, StatusCode::OK);
    let body = response.json();
    assert_eq!(body["status"], "ok");
    assert_eq!(body["version"], env!("CARGO_PKG_VERSION"));
    assert!(body["uptime_s"].is_number());
    assert!(
        response.header("x-request-id").is_some(),
        "every response carries a correlation id"
    );
}

#[tokio::test]
async fn readiness_reports_503_when_the_database_is_unreachable() {
    let app = common::TestApp::without_database();

    let response = app.get("/health/ready").await;

    // 503, not 500: this process is fine, a dependency is not, and the orchestrator should stop
    // routing here without restarting anything.
    assert_eq!(response.status, StatusCode::SERVICE_UNAVAILABLE);
    let body = response.json();
    assert_eq!(body["status"], "degraded");
    assert_eq!(body["checks"]["database"], "down");
}

#[tokio::test]
async fn readiness_reports_up_against_a_real_database() {
    let Some(app) = common::app().await else {
        return;
    };

    let response = app.get("/health/ready").await;

    assert_eq!(
        response.status,
        StatusCode::OK,
        "readiness body: {}",
        response.text()
    );
    let body = response.json();
    assert_eq!(body["status"], "ok");
    assert_eq!(
        body["checks"]["database"], "up",
        "a working pool must report the database as up"
    );
}

#[tokio::test]
async fn metrics_are_rendered_as_prometheus_text() {
    let app = common::TestApp::without_database();

    let response = app.get("/metrics").await;

    assert_eq!(response.status, StatusCode::OK);
    assert_eq!(
        response.header("content-type"),
        Some("text/plain; version=0.0.4; charset=utf-8"),
        "Prometheus scrapers select on the exposition content type"
    );
    assert!(
        response.text().starts_with("# HELP http_requests_total"),
        "metrics body: {}",
        response.text()
    );
}

#[tokio::test]
async fn the_api_index_reports_the_build_it_is_serving() {
    let app = common::TestApp::without_database();

    let response = app.get("/api/v1").await;

    assert_eq!(response.status, StatusCode::OK);
    let body = response.json();
    assert_eq!(body["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(body["environment"], "development");
    assert_eq!(body["liveness"], "/health/live");
    assert_eq!(body["readiness"], "/health/ready");
}

#[tokio::test]
async fn an_unknown_route_is_a_problem_document() {
    let app = common::TestApp::without_database();

    let response = app.get("/no/such/route").await;

    assert_eq!(response.status, StatusCode::NOT_FOUND);
    assert_eq!(
        response.header("content-type"),
        Some("application/problem+json"),
        "a client that parses problem documents must never receive plain text"
    );
    assert_eq!(response.problem_type(), problem_type("not-found"));
    assert_eq!(response.json()["status"], 404);
}

#[tokio::test]
async fn the_operational_endpoints_are_not_throttled() {
    let app = common::TestApp::without_database();

    // The limiter is mounted on `/api/v1` only. A probe that receives `429` takes the instance
    // out of rotation for a reason that has nothing to do with its health.
    for _ in 0..150 {
        assert_eq!(
            app.get("/health/live").await.status,
            StatusCode::OK,
            "liveness must never be rate limited"
        );
    }
}
