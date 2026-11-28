//! Startup wiring: configuration in, running application out.
//!
//! The process entry point stays trivial and this module owns the order of operations, which
//! is the part that matters:
//!
//! 1. Validate configuration (already done by [`Settings::load`]).
//! 2. Install logging, so every later step is observable.
//! 3. Build dependencies: the connection pool, then migrations.
//! 4. Assemble state, then the router.
//!
//! Nothing here binds a socket; [`Application::serve`] does that, which keeps the whole
//! application constructible in a test without a port.

mod application;
mod dependencies;

pub use application::{Application, build_application};
pub use dependencies::Dependencies;
