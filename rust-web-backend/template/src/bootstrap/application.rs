//! Application construction and serving.

use std::{future::Future, net::SocketAddr, sync::Arc};

use axum::Router;
use tokio::net::TcpListener;

use crate::{config::Settings, errors::ApplicationError, observability::logging, state::AppState};

use super::dependencies::Dependencies;

/// Validates the process, builds its dependencies and returns a ready application.
///
/// Fails — and the caller exits — when configuration is rejected, the database cannot be
/// reached, or a migration fails. A partially initialised process must never start serving.
pub async fn build_application(settings: Settings) -> Result<Application, ApplicationError> {
    let settings = Arc::new(settings);

    // Logging first: anything that fails after this point must be visible in the configured
    // format, including the database failure that is most likely to happen in production.
    logging::init(&settings)?;

    tracing::info!(
        environment = %settings.environment,
        version = env!("CARGO_PKG_VERSION"),
        "starting application"
    );

    let dependencies = Dependencies::build(&settings).await?;
    let state = AppState::new(Arc::clone(&settings), dependencies);
    let router = crate::http::router::build(&state);

    tracing::info!(
        address = %settings.socket_addr(),
        "application assembled"
    );

    Ok(Application { state, router })
}

/// A constructed application: state plus the assembled route table.
#[derive(Debug)]
pub struct Application {
    state: AppState,
    router: Router,
}

impl Application {
    /// Exposes the shared state, mostly for tests that need the pool.
    pub fn state(&self) -> &AppState {
        &self.state
    }

    /// Consumes the application, returning the router for `tower::ServiceExt` tests.
    pub fn into_router(self) -> Router {
        self.router
    }

    /// Serves until `shutdown` resolves, then drains in-flight requests.
    ///
    /// Two details make this production-safe:
    ///
    /// - Connect info is attached, so middleware can rate-limit by peer address.
    /// - The listener is passed in, so a test can bind port 0 and assert on the real address.
    pub async fn serve(
        self,
        listener: TcpListener,
        shutdown: impl Future<Output = ()> + Send + 'static,
    ) -> Result<(), ApplicationError> {
        axum::serve(
            listener,
            self.router
                .into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(shutdown)
        .await
        .map_err(ApplicationError::Server)
    }
}

/// Resolves when the process is asked to stop.
///
/// Handles `Ctrl-C` for local development and `SIGTERM` for every container orchestrator.
/// If installing a handler fails, the future never resolves rather than aborting shutdown
/// handling: a process that ignores SIGTERM is worse than one that logs why it cannot.
pub async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            tracing::error!(%error, "failed to listen for ctrl-c; shutdown will not be graceful");
            std::future::pending::<()>().await;
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            },
            Err(error) => {
                tracing::error!(%error, "failed to listen for SIGTERM; shutdown will not be graceful");
                std::future::pending::<()>().await;
            },
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {}
        () = terminate => {}
    }

    tracing::info!("shutdown signal received; draining in-flight requests");
}
