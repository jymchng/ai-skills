//! Process entry point.
//!
//! Deliberately small: load the environment, load configuration, assemble the application,
//! bind, serve, shut down. Every step that can fail returns an error that reaches
//! [`std::process::ExitCode::FAILURE`] — no `unwrap`, no silent fallback, no `process::exit`
//! in the middle of an initialisation sequence.

#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

use std::process::ExitCode;

use {{crate_name}}::{
    bootstrap::{build_application, shutdown_signal},
    config::Settings,
    errors::ApplicationError,
};

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            // Logging may not be initialised yet (a configuration failure happens before it),
            // so the failure is also written to stderr. `Display` for `ApplicationError` never
            // includes a secret.
            eprintln!("fatal: {error}");
            ExitCode::FAILURE
        },
    }
}

async fn run() -> Result<(), ApplicationError> {
    load_dotenv();

    let settings = Settings::load()?;
    // Resolved before `settings` is moved into the application.
    let address = settings.socket_addr();

    let application = build_application(settings).await?;

    let listener = tokio::net::TcpListener::bind(address).await?;
    tracing::info!(%address, "listening");

    application.serve(listener, shutdown_signal()).await?;

    tracing::info!("shutdown complete");
    Ok(())
}

/// Loads `.env` when the file exists.
///
/// Missing is normal: a container receives its environment from the orchestrator. A file that
/// exists but cannot be read is a real problem, so it is reported rather than ignored.
fn load_dotenv() {
    if !std::path::Path::new(".env").exists() {
        return;
    }
    if let Err(error) = dotenvy::from_filename(".env") {
        eprintln!("warning: .env exists but could not be loaded: {error}");
    }
}
