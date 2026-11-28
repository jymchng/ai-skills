//! `tracing` subscriber installation.
//!
//! Called once, as the first thing startup does after configuration is validated, so that
//! every later failure — a pool that cannot connect, a migration that fails — is visible in
//! the configured format.

use std::io::IsTerminal;

use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

use crate::{config::LogFormat, config::Settings, errors::ApplicationError};

/// Installs the global subscriber.
///
/// `RUST_LOG`, when set, wins over `observability.log_level`: an operator debugging a live
/// process should not have to restart it with different configuration.
pub fn init(settings: &Settings) -> Result<(), ApplicationError> {
    let filter = EnvFilter::try_from_default_env()
        .or_else(|_| EnvFilter::try_new(settings.observability.log_level.trim()))
        .map_err(|error| {
            ApplicationError::Telemetry(format!("invalid log filter: {error}"))
        })?;

    let registry = tracing_subscriber::registry().with(filter);

    match settings.observability.log_format {
        LogFormat::Json => registry
            .with(
                tracing_subscriber::fmt::layer()
                    // One flat object per line: a log shipper indexes fields, not strings.
                    .json()
                    .flatten_event(true)
                    .with_current_span(true)
                    .with_span_list(true)
                    .with_target(true),
            )
            .try_init()
            .map_err(|error| ApplicationError::Telemetry(error.to_string())),
        LogFormat::Pretty => registry
            .with(
                tracing_subscriber::fmt::layer()
                    .with_target(true)
                    .with_level(true)
                    // Colour only when a human is looking at the output.
                    .with_ansi(std::io::stdout().is_terminal()),
            )
            .try_init()
            .map_err(|error| ApplicationError::Telemetry(error.to_string())),
    }
}

/// Installs a subscriber that is safe to call from tests, which may run `init` repeatedly.
///
/// Returns `false` when a global subscriber was already installed, which is not an error.
pub fn init_for_tests() -> bool {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::new("warn"))
        .with_test_writer()
        .try_init()
        .is_ok()
}
