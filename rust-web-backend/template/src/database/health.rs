//! Dependency health probing.
//!
//! A probe answers "can this process serve a request that needs this dependency right now".
//! It is not a liveness check: the database being down must never restart the process.

use std::time::Duration;

use serde::Serialize;
use sqlx::PgPool;

/// Result of a dependency probe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HealthStatus {
    /// The dependency answered correctly.
    Up,
    /// The dependency refused, errored or timed out.
    Down,
}

impl HealthStatus {
    /// Whether this status allows traffic.
    pub fn is_up(self) -> bool {
        matches!(self, Self::Up)
    }
}

/// Runs `SELECT 1` against the pool, bounded by `timeout`.
///
/// A timeout is treated as `Down` rather than propagated: readiness must answer quickly even
/// when the database is unreachable, because the orchestrator uses the answer to decide
/// whether to route traffic here.
pub async fn probe(pool: &PgPool, timeout: Duration) -> HealthStatus {
    let query = sqlx::query_scalar::<_, i32>("SELECT 1").fetch_one(pool);

    match tokio::time::timeout(timeout, query).await {
        Ok(Ok(1)) => HealthStatus::Up,
        Ok(Ok(unexpected)) => {
            tracing::warn!(
                value = unexpected,
                "database health probe returned an unexpected value"
            );
            HealthStatus::Down
        },
        Ok(Err(error)) => {
            tracing::warn!(error = %error, "database health probe failed");
            HealthStatus::Down
        },
        Err(_) => {
            tracing::warn!(
                timeout_ms = timeout.as_millis(),
                "database health probe timed out"
            );
            HealthStatus::Down
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_up_is_traffic_ready() {
        assert!(HealthStatus::Up.is_up());
        assert!(!HealthStatus::Down.is_up());
    }

    #[test]
    fn statuses_serialize_as_snake_case() {
        assert_eq!(
            serde_json::to_string(&HealthStatus::Down).expect("serializable"),
            "\"down\""
        );
    }
}
