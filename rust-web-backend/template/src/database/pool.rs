//! Connection pool construction and migration execution.
//!
//! Both functions take explicit configuration and return [`ApplicationError`]; nothing here
//! reads the environment directly, so a test can build a pool against any database.

use std::time::Duration;

use sqlx::{
    PgPool,
    postgres::{PgPoolOptions, PgSslMode},
};

use crate::{config::DatabaseSettings, errors::ApplicationError};

/// Builds a pooled connection to PostgreSQL.
///
/// Every limit comes from configuration, because the failure mode of a mis-sized pool is
/// invisible until traffic arrives: too small and requests queue on `acquire_timeout`, too
/// large and the database refuses connections under load.
pub async fn connect(settings: &DatabaseSettings) -> Result<PgPool, ApplicationError> {
    let options = PgPoolOptions::new()
        .max_connections(settings.max_connections)
        .min_connections(settings.min_connections)
        .acquire_timeout(Duration::from_millis(settings.acquire_timeout_ms))
        .idle_timeout(Duration::from_secs(settings.idle_timeout_s))
        .max_lifetime(Duration::from_secs(settings.max_lifetime_s))
        // A stale pooled connection turns a routine database restart into a burst of failed
        // requests; one cheap round trip avoids that.
        .test_before_acquire(true);

    let pool = options
        .connect(settings.url.expose())
        .await
        .map_err(ApplicationError::Database)?;

    tracing::info!(
        max_connections = settings.max_connections,
        min_connections = settings.min_connections,
        // Never the URL: it carries the password.
        tls = ?tls_mode(settings),
        "database pool created"
    );

    Ok(pool)
}

/// Applies every migration embedded in the binary.
///
/// `sqlx::migrate!` reads `./migrations` at compile time and embeds the files, so a deployed
/// artefact carries the schema it expects. Migrations run under a database advisory lock, so
/// several replicas starting at once cannot apply the same migration twice.
pub async fn migrate(pool: &PgPool) -> Result<(), ApplicationError> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .map_err(ApplicationError::Migration)?;
    tracing::info!("database migrations applied");
    Ok(())
}

/// TLS mode requested by the connection string, for the startup log.
///
/// Reported as an enum rather than the raw URL so a misconfiguration is visible without
/// exposing credentials.
fn tls_mode(settings: &DatabaseSettings) -> PgSslMode {
    let url = settings.url.expose();
    if url.contains("sslmode=disable") {
        PgSslMode::Disable
    } else if url.contains("sslmode=require") {
        PgSslMode::Require
    } else if url.contains("sslmode=verify-full") {
        PgSslMode::VerifyFull
    } else if url.contains("sslmode=verify-ca") {
        PgSslMode::VerifyCa
    } else {
        // SQLx's default for a URL without `sslmode` is `prefer`.
        PgSslMode::Prefer
    }
}
