//! Configuration loading and validation.
//!
//! One typed [`Settings`] tree is the only way application code reads configuration. The
//! layering is fixed and ordered, and every layer is a real file or a real environment
//! variable rather than a convention someone has to remember:
//!
//! 1. `config/default.toml` — committed, every non-secret default.
//! 2. `config/<APP_ENV>.toml` — committed, per-environment overrides.
//! 3. `APP__*` environment variables — the deployment's injection point.
//! 4. `DATABASE_URL` — honoured because every PostgreSQL tool understands it.
//!
//! Later layers win. Validation happens once, after merging, and refuses to start the
//! process rather than falling back to an insecure default.

mod settings;

pub use settings::{
    AuthSettings, ConfigError, CorsSettings, DatabaseSettings, DocsSettings, Environment,
    HttpSettings, LogFormat, ObservabilitySettings, Secret, ServerSettings, Settings,
};
