//! Operational endpoints: liveness, readiness and metrics.
//!
//! These three are deliberately outside `/api/v1` and outside authentication:
//!
//! - **Liveness** must not touch a dependency. A database outage is not a reason to restart
//!   the process, and a restart cannot fix it.
//! - **Readiness** may touch a dependency, but with a short timeout, because the orchestrator
//!   is waiting on the answer.
//! - **Metrics** is process state; scrape it from inside the network, never expose it publicly.

use std::time::Duration;

use axum::{
    Json,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;

use crate::{
    database::health::{self, HealthStatus},
    state::AppState,
};

/// Upper bound on a readiness probe.
///
/// Longer than a healthy query needs, short enough that a hung database still produces an
/// answer while the orchestrator's own probe timeout is pending.
pub const READINESS_TIMEOUT: Duration = Duration::from_secs(2);

/// Body returned by `/health/live`.
#[derive(Debug, Serialize)]
pub struct Liveness {
    /// Always `"ok"`: reaching this handler is the signal.
    pub status: &'static str,
    /// Build version, useful when several versions run side by side.
    pub version: &'static str,
    /// Seconds since the process started.
    pub uptime_s: u64,
}

/// Body returned by `/health/ready`.
#[derive(Debug, Serialize)]
pub struct Readiness {
    /// `"ok"` when every check passed, `"degraded"` otherwise.
    pub status: &'static str,
    /// Per-dependency results.
    pub checks: ReadinessChecks,
}

/// Individual dependency checks.
#[derive(Debug, Serialize)]
pub struct ReadinessChecks {
    /// PostgreSQL reachability.
    pub database: HealthStatus,
}

/// Reports that the process is running.
///
/// Never queries anything: this is the endpoint that decides whether to kill the container.
pub async fn live(State(state): State<AppState>) -> impl IntoResponse {
    Json(Liveness {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
        uptime_s: state.uptime().as_secs(),
    })
}

/// Reports whether this instance should receive traffic.
pub async fn ready(State(state): State<AppState>) -> Response {
    let database = health::probe(state.database(), READINESS_TIMEOUT).await;
    let ready = database.is_up();

    let body = Readiness {
        status: if ready { "ok" } else { "degraded" },
        checks: ReadinessChecks { database },
    };

    let status = if ready {
        StatusCode::OK
    } else {
        // 503, not 500: the instance is healthy, a dependency is not, and the orchestrator
        // should stop routing here without restarting anything.
        StatusCode::SERVICE_UNAVAILABLE
    };

    (status, Json(body)).into_response()
}

/// Renders Prometheus text exposition for this process.
pub async fn metrics(State(state): State<AppState>) -> Response {
    (
        StatusCode::OK,
        [(
            header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        state.metrics().render(),
    )
        .into_response()
}
