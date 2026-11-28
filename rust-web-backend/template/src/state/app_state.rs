//! The value every handler receives.
//!
//! Axum clones the state per request, so everything expensive sits behind an `Arc` or is a
//! pool handle that is itself cheap to clone. Nothing request-specific is stored here: a
//! handler that mutates shared state is a bug, not a pattern.

use std::{sync::Arc, time::Duration};

use sqlx::PgPool;

use crate::{bootstrap::Dependencies, config::Settings, observability::metrics::Metrics};

/// Cloned into every request by the router.
#[derive(Debug, Clone)]
pub struct AppState {
    settings: Arc<Settings>,
    database: PgPool,
    metrics: Arc<Metrics>,
    started_at: std::time::Instant,
}

impl AppState {
    /// Builds state from validated settings and initialised dependencies.
    pub fn new(settings: Arc<Settings>, dependencies: Dependencies) -> Self {
        Self {
            settings,
            database: dependencies.database,
            metrics: dependencies.metrics,
            started_at: dependencies.started_at,
        }
    }

    /// Validated configuration.
    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    /// Shared settings handle, for types that need to outlive a borrow.
    pub fn settings_arc(&self) -> Arc<Settings> {
        Arc::clone(&self.settings)
    }

    /// PostgreSQL pool.
    pub fn database(&self) -> &PgPool {
        &self.database
    }

    /// Process metrics.
    pub fn metrics(&self) -> &Metrics {
        &self.metrics
    }

    /// Shared metrics handle, for middleware that outlives a borrow of the state.
    pub fn metrics_arc(&self) -> Arc<Metrics> {
        Arc::clone(&self.metrics)
    }

    /// How long this process has been running.
    pub fn uptime(&self) -> Duration {
        self.started_at.elapsed()
    }
}
