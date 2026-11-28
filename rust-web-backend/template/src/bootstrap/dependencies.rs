//! Long-lived dependencies, built once at startup.

use std::{sync::Arc, time::Instant};

use sqlx::PgPool;

use crate::{
    config::Settings,
    database::{self, pool},
    errors::ApplicationError,
    observability::metrics::Metrics,
};

/// Everything a request may need that should not be rebuilt per request.
#[derive(Debug)]
pub struct Dependencies {
    /// PostgreSQL connection pool.
    pub database: PgPool,
    /// Process metrics registry.
    pub metrics: Arc<Metrics>,
    /// Startup instant, used to report uptime.
    pub started_at: Instant,
}

impl Dependencies {
    /// Connects to PostgreSQL and brings the schema up to date.
    ///
    /// Migrations run before the router is built: serving traffic against a schema the code
    /// does not expect is the failure this ordering prevents.
    pub async fn build(settings: &Settings) -> Result<Self, ApplicationError> {
        let started_at = Instant::now();
        let database = pool::connect(&settings.database).await?;
        pool::migrate(&database).await?;

        tracing::info!(
            connect_ms = started_at.elapsed().as_millis(),
            "dependencies initialised"
        );

        Ok(Self {
            database,
            metrics: Arc::new(Metrics::new()),
            started_at,
        })
    }

    /// Whether the database currently answers a trivial query.
    pub async fn database_is_up(&self, timeout: std::time::Duration) -> bool {
        database::health::probe(&self.database, timeout)
            .await
            .is_up()
    }
}
