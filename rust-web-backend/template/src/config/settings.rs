//! Typed configuration, merging and validation.
//!
//! The two rules this module exists to enforce:
//!
//! - **Secrets are wrapped.** [`Secret`] redacts itself in `Debug`, so a `tracing::info!`
//!   that prints a whole `Settings` cannot leak a password or a signing key.
//! - **Invalid configuration never reaches a handler.** [`Settings::load`] merges, then
//!   [`Settings::validate`] collects *every* problem and returns them together; the process
//!   exits before it binds a socket.

use std::{fmt, net::IpAddr, path::Path, str::FromStr};

use figment::{
    Figment,
    providers::{Env, Format, Toml},
};
use serde::Deserialize;

/// Environment variable that selects the per-environment configuration file.
pub const ENVIRONMENT_VARIABLE: &str = "APP_ENV";

/// Default configuration file, relative to the process working directory.
pub const DEFAULT_CONFIG_PATH: &str = "config/default.toml";

/// Longest secret this process will accept, to catch an accidental paste of a key blob.
const MAX_SECRET_LEN: usize = 4096;

/// A string whose contents never appear in logs.
///
/// `Debug` prints `Secret([redacted])`, and there is deliberately no `Display` impl: the only
/// way to read the value is [`Secret::expose`], which makes every use a grep-able decision.
#[derive(Clone, Deserialize)]
#[serde(transparent)]
pub struct Secret(String);

impl Secret {
    /// Wraps a value that must not be logged.
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// Returns the underlying value.
    ///
    /// Call this at the point of use — a connection pool, a token signer — and nowhere else.
    pub fn expose(&self) -> &str {
        &self.0
    }

    /// Byte length of the secret, without exposing it.
    pub fn len(&self) -> usize {
        self.0.len()
    }

    /// Whether the secret is empty, which validation treats as "not configured".
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Secret([redacted])")
    }
}

impl Default for Secret {
    fn default() -> Self {
        Self(String::new())
    }
}

impl From<String> for Secret {
    fn from(value: String) -> Self {
        Self(value)
    }
}

/// Deployment environment. Selects `config/<name>.toml` and tightens validation in
/// production.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Environment {
    /// Developer machines and CI: verbose logs, permissive CORS.
    #[default]
    Development,
    /// Pre-production: production-like data, non-production credentials.
    Staging,
    /// Real traffic: no wildcard CORS, no plaintext database connection.
    Production,
}

impl Environment {
    /// Lowercase name, matching the configuration filename.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Development => "development",
            Self::Staging => "staging",
            Self::Production => "production",
        }
    }

    /// Whether this is the production environment.
    pub fn is_production(self) -> bool {
        matches!(self, Self::Production)
    }

    /// Reads [`ENVIRONMENT_VARIABLE`], defaulting to development when unset.
    pub fn from_env() -> Result<Self, ConfigError> {
        match std::env::var(ENVIRONMENT_VARIABLE) {
            Ok(value) => value.parse(),
            Err(std::env::VarError::NotPresent) => Ok(Self::default()),
            Err(std::env::VarError::NotUnicode(_)) => Err(ConfigError::InvalidEnvironment {
                value: "<non-unicode>".to_owned(),
            }),
        }
    }
}

impl fmt::Display for Environment {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

impl FromStr for Environment {
    type Err = ConfigError;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "development" | "dev" => Ok(Self::Development),
            "staging" | "stage" => Ok(Self::Staging),
            "production" | "prod" => Ok(Self::Production),
            _ => Err(ConfigError::InvalidEnvironment {
                value: value.to_owned(),
            }),
        }
    }
}

/// Log output format.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogFormat {
    /// Human-readable, ANSI-coloured when stdout is a terminal.
    #[default]
    Pretty,
    /// One JSON object per line, for a log shipper.
    Json,
}

/// Address and port the HTTP server binds to.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct ServerSettings {
    /// Interface to bind. `0.0.0.0` in a container, `127.0.0.1` on a laptop.
    pub host: IpAddr,
    /// TCP port.
    pub port: u16,
}

impl Default for ServerSettings {
    fn default() -> Self {
        Self {
            host: IpAddr::from([127, 0, 0, 1]),
            port: 8080,
        }
    }
}

/// PostgreSQL connection and pool settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct DatabaseSettings {
    /// Connection string. Contains a password, so it is a [`Secret`].
    pub url: Secret,
    /// Upper bound on simultaneous connections held by this process.
    pub max_connections: u32,
    /// Connections kept warm even when idle.
    pub min_connections: u32,
    /// How long to wait for a free connection before failing the request.
    pub acquire_timeout_ms: u64,
    /// Close connections idle for longer than this.
    pub idle_timeout_s: u64,
    /// Recycle connections older than this, so failovers are eventually picked up.
    pub max_lifetime_s: u64,
}

impl Default for DatabaseSettings {
    fn default() -> Self {
        Self {
            url: Secret::default(),
            max_connections: 10,
            min_connections: 1,
            acquire_timeout_ms: 3_000,
            idle_timeout_s: 600,
            max_lifetime_s: 1_800,
        }
    }
}

impl DatabaseSettings {
    /// Total connections this process is allowed to open.
    ///
    /// Useful when sizing the database's own `max_connections`: instances × this value must
    /// stay below it.
    pub fn connection_budget(&self, instances: u32) -> u32 {
        self.max_connections.saturating_mul(instances)
    }
}

/// Authentication and password-hashing settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct AuthSettings {
    /// HMAC key used to sign access and refresh tokens.
    pub jwt_secret: Secret,
    /// `iss` claim written into every token and required on validation.
    pub jwt_issuer: String,
    /// `aud` claim written into every token and required on validation.
    pub jwt_audience: String,
    /// Access-token lifetime in seconds.
    pub access_token_ttl_s: i64,
    /// Refresh-token lifetime in seconds.
    pub refresh_token_ttl_s: i64,
    /// Argon2id memory cost in KiB.
    pub argon2_memory_kib: u32,
    /// Argon2id time cost (iterations).
    pub argon2_iterations: u32,
    /// Argon2id parallelism (lanes).
    pub argon2_parallelism: u32,
}

impl Default for AuthSettings {
    fn default() -> Self {
        Self {
            jwt_secret: Secret::default(),
            jwt_issuer: "http://localhost:8080".to_owned(),
            jwt_audience: "api".to_owned(),
            access_token_ttl_s: 900,
            refresh_token_ttl_s: 2_592_000,
            argon2_memory_kib: 19_456,
            argon2_iterations: 2,
            argon2_parallelism: 1,
        }
    }
}

/// Browser origins allowed to call the API.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct CorsSettings {
    /// Exact origins. Empty means "install no CORS layer at all", which is correct for a
    /// service that only talks to other services.
    pub allowed_origins: Vec<String>,
}

/// Per-request resource limits.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct HttpSettings {
    /// Wall-clock budget for one request.
    pub request_timeout_s: u64,
    /// Largest accepted request body, in bytes.
    pub max_body_bytes: usize,
    /// Requests allowed per minute per client address.
    pub rate_limit_per_minute: u32,
}

impl Default for HttpSettings {
    fn default() -> Self {
        Self {
            request_timeout_s: 10,
            max_body_bytes: 1_048_576,
            rate_limit_per_minute: 120,
        }
    }
}

/// Logging settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct ObservabilitySettings {
    /// Output format.
    pub log_format: LogFormat,
    /// Minimum level, as understood by `tracing_subscriber::EnvFilter`.
    pub log_level: String,
}

impl Default for ObservabilitySettings {
    fn default() -> Self {
        Self {
            log_format: LogFormat::Pretty,
            log_level: "info".to_owned(),
        }
    }
}

/// API documentation settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct DocsSettings {
    /// Whether `/openapi.json` and the interactive reference are served.
    pub enabled: bool,
}

impl Default for DocsSettings {
    fn default() -> Self {
        Self { enabled: true }
    }
}

/// The complete, validated configuration tree.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Deployment environment, always taken from `APP_ENV`.
    pub environment: Environment,
    /// HTTP bind address.
    pub server: ServerSettings,
    /// PostgreSQL pool.
    pub database: DatabaseSettings,
    /// Tokens and password hashing.
    pub auth: AuthSettings,
    /// CORS policy.
    pub cors: CorsSettings,
    /// Request limits.
    pub http: HttpSettings,
    /// Logging.
    pub observability: ObservabilitySettings,
    /// API documentation.
    pub docs: DocsSettings,
}

impl Settings {
    /// Loads configuration for the environment named by [`ENVIRONMENT_VARIABLE`].
    pub fn load() -> Result<Self, ConfigError> {
        Self::load_for(Environment::from_env()?)
    }

    /// Loads configuration for an explicit environment.
    ///
    /// Separate from [`Settings::load`] so tests can pin the environment without mutating
    /// the process environment.
    pub fn load_for(environment: Environment) -> Result<Self, ConfigError> {
        let default_path = Path::new(DEFAULT_CONFIG_PATH);
        if !default_path.exists() {
            return Err(ConfigError::MissingDefaults {
                path: DEFAULT_CONFIG_PATH.to_owned(),
            });
        }

        let environment_path = format!("config/{}.toml", environment.as_str());
        let mut figment = Figment::new().merge(Toml::file(default_path));
        if Path::new(&environment_path).exists() {
            figment = figment.merge(Toml::file(environment_path));
        }

        let figment = figment
            // `APP__AUTH__JWT_SECRET` -> `auth.jwt_secret`. The double underscore keeps
            // single underscores available inside field names.
            .merge(Env::prefixed("APP__").split("__"))
            // `DATABASE_URL` is the one name every PostgreSQL tool already agrees on, so it
            // is accepted verbatim rather than forced into the `APP__` scheme.
            .merge(Env::raw().only(&["DATABASE_URL"]).map(|key| {
                if key == "database_url" {
                    "database.url".to_owned()
                } else {
                    key
                }
            }));

        let mut settings: Settings = figment
            .extract()
            .map_err(|error| ConfigError::Load(error.to_string()))?;
        // The environment is decided by `APP_ENV` alone; a stale value in a config file must
        // never disagree with the file that was actually loaded.
        settings.environment = environment;
        settings.validate()?;
        Ok(settings)
    }

    /// Returns every configuration problem at once, so one run fixes all of them.
    pub fn validate(&self) -> Result<(), ConfigError> {
        let mut problems = Vec::new();

        if self.server.port == 0 {
            problems.push("server.port must not be 0".to_owned());
        }

        let database_url = self.database.url.expose().trim();
        if database_url.is_empty() {
            problems
                .push("database.url is empty; set DATABASE_URL or APP__DATABASE__URL".to_owned());
        } else if !(database_url.starts_with("postgres://")
            || database_url.starts_with("postgresql://"))
        {
            problems.push("database.url must start with postgres:// or postgresql://".to_owned());
        } else if self.environment.is_production() && database_url.contains("sslmode=disable") {
            problems.push(
                "database.url disables TLS (sslmode=disable), which is not allowed in production"
                    .to_owned(),
            );
        }
        if !(1..=200).contains(&self.database.max_connections) {
            problems.push("database.max_connections must be between 1 and 200".to_owned());
        }
        if self.database.min_connections > self.database.max_connections {
            problems.push(
                "database.min_connections must not exceed database.max_connections".to_owned(),
            );
        }
        if self.database.acquire_timeout_ms < 100 {
            problems.push("database.acquire_timeout_ms must be at least 100".to_owned());
        }
        if self.database.idle_timeout_s == 0 || self.database.max_lifetime_s == 0 {
            problems.push(
                "database.idle_timeout_s and database.max_lifetime_s must be greater than 0"
                    .to_owned(),
            );
        }

        self.validate_auth(&mut problems);
        self.validate_cors(&mut problems);

        if !(1..=120).contains(&self.http.request_timeout_s) {
            problems.push("http.request_timeout_s must be between 1 and 120".to_owned());
        }
        if !(1_024..=33_554_432).contains(&self.http.max_body_bytes) {
            problems
                .push("http.max_body_bytes must be between 1024 and 33554432 (32 MiB)".to_owned());
        }
        if self.http.rate_limit_per_minute == 0 {
            problems.push("http.rate_limit_per_minute must be greater than 0".to_owned());
        }

        let level = self.observability.log_level.trim();
        if level.eq_ignore_ascii_case("off")
            || level
                .parse::<tracing_subscriber::filter::LevelFilter>()
                .is_err()
        {
            // A level is accepted only if `tracing_subscriber` can parse it on its own, and
            // `off` is refused: a service that logs nothing cannot be operated. Directive
            // syntax (`my_crate=debug`) belongs in `RUST_LOG`, not in the file.
            problems.push(
                "observability.log_level must be one of trace, debug, info, warn, error".to_owned(),
            );
        }

        if problems.is_empty() {
            Ok(())
        } else {
            Err(ConfigError::Invalid { problems })
        }
    }

    fn validate_auth(&self, problems: &mut Vec<String>) {
        let secret = self.auth.jwt_secret.expose();
        if secret.is_empty() {
            problems.push(
                "auth.jwt_secret is empty; set APP__AUTH__JWT_SECRET (openssl rand -base64 48)"
                    .to_owned(),
            );
        } else if secret.len() < 32 {
            problems.push("auth.jwt_secret must be at least 32 bytes".to_owned());
        } else if secret.len() > MAX_SECRET_LEN {
            problems.push(format!(
                "auth.jwt_secret must be at most {MAX_SECRET_LEN} bytes"
            ));
        } else if secret.contains("replace-me") || secret.contains("changeme") {
            problems.push(
                "auth.jwt_secret still contains the example placeholder; generate a real secret"
                    .to_owned(),
            );
        }

        if self.auth.jwt_issuer.trim().is_empty() {
            problems.push("auth.jwt_issuer must not be empty".to_owned());
        }
        if self.auth.jwt_audience.trim().is_empty() {
            problems.push("auth.jwt_audience must not be empty".to_owned());
        }
        if !(60..=3_600).contains(&self.auth.access_token_ttl_s) {
            problems.push("auth.access_token_ttl_s must be between 60 and 3600".to_owned());
        }
        if self.auth.refresh_token_ttl_s <= self.auth.access_token_ttl_s {
            problems.push(
                "auth.refresh_token_ttl_s must be longer than auth.access_token_ttl_s".to_owned(),
            );
        }
        if self.auth.refresh_token_ttl_s > 7_776_000 {
            problems.push("auth.refresh_token_ttl_s must not exceed 90 days".to_owned());
        }
        if !(8_192..=1_048_576).contains(&self.auth.argon2_memory_kib) {
            problems
                .push("auth.argon2_memory_kib must be between 8192 and 1048576 (KiB)".to_owned());
        }
        if !(1..=10).contains(&self.auth.argon2_iterations) {
            problems.push("auth.argon2_iterations must be between 1 and 10".to_owned());
        }
        if !(1..=16).contains(&self.auth.argon2_parallelism) {
            problems.push("auth.argon2_parallelism must be between 1 and 16".to_owned());
        }
    }

    fn validate_cors(&self, problems: &mut Vec<String>) {
        for origin in &self.cors.allowed_origins {
            if origin == "*" {
                if self.environment.is_production() {
                    problems.push(
                        "cors.allowed_origins must not contain \"*\" in production".to_owned(),
                    );
                }
                continue;
            }
            if !(origin.starts_with("http://") || origin.starts_with("https://")) {
                problems.push(format!(
                    "cors.allowed_origins entry {origin:?} must start with http:// or https://"
                ));
            }
            // An origin is copied into a response header verbatim. A control character here
            // would either be rejected at response time (a 500 the operator cannot reproduce) or,
            // worse, split the header. The CORS layer therefore relies on this check and can
            // treat every configured origin as encodable.
            if !origin.chars().all(|character| character.is_ascii_graphic()) {
                problems.push(format!(
                    "cors.allowed_origins entry {origin:?} must contain only visible ASCII characters"
                ));
            }
        }
    }

    /// Socket address the HTTP server should bind.
    pub fn socket_addr(&self) -> std::net::SocketAddr {
        std::net::SocketAddr::new(self.server.host, self.server.port)
    }
}

/// Why configuration could not be loaded or was rejected.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    /// The committed defaults are missing, which means the process is not running from the
    /// project root (or the image did not copy `config/`).
    #[error("configuration file {path} is missing; run from the project root or set APP_ENV")]
    MissingDefaults {
        /// Path that was expected.
        path: String,
    },
    /// `APP_ENV` was set to something the process does not know.
    #[error("APP_ENV must be one of development, staging, production (got {value:?})")]
    InvalidEnvironment {
        /// Offending value.
        value: String,
    },
    /// Layering or deserialization failed: a missing field, a wrong type.
    #[error("configuration could not be loaded: {0}")]
    Load(String),
    /// Every validation failure, collected in one error.
    #[error("configuration is invalid: {}", .problems.join("; "))]
    Invalid {
        /// One human-readable line per problem.
        problems: Vec<String>,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_settings() -> Settings {
        let mut settings = Settings::default();
        settings.database.url = Secret::new("postgres://app:app@localhost:5432/app");
        settings.auth.jwt_secret = Secret::new("a".repeat(48));
        settings
    }

    #[test]
    fn defaults_are_rejected_because_they_have_no_secrets() {
        let error = Settings::default().validate().expect_err("must fail");
        let message = error.to_string();
        assert!(message.contains("database.url"), "{message}");
        assert!(message.contains("auth.jwt_secret"), "{message}");
    }

    #[test]
    fn a_fully_configured_tree_passes() {
        valid_settings().validate().expect("valid settings");
    }

    #[test]
    fn short_secrets_are_rejected() {
        let mut settings = valid_settings();
        settings.auth.jwt_secret = Secret::new("too-short");
        let error = settings.validate().expect_err("must fail");
        assert!(error.to_string().contains("at least 32 bytes"));
    }

    #[test]
    fn placeholder_secrets_are_rejected() {
        let mut settings = valid_settings();
        settings.auth.jwt_secret = Secret::new(format!("replace-me-{}", "x".repeat(40)));
        let error = settings.validate().expect_err("must fail");
        assert!(error.to_string().contains("placeholder"));
    }

    #[test]
    fn production_refuses_plaintext_database_connections() {
        let mut settings = valid_settings();
        settings.environment = Environment::Production;
        settings.database.url = Secret::new("postgres://app:app@db:5432/app?sslmode=disable");
        let error = settings.validate().expect_err("must fail");
        assert!(error.to_string().contains("sslmode=disable"));
    }

    #[test]
    fn production_refuses_wildcard_cors() {
        let mut settings = valid_settings();
        settings.environment = Environment::Production;
        settings.cors.allowed_origins = vec!["*".to_owned()];
        let error = settings.validate().expect_err("must fail");
        assert!(error.to_string().contains("must not contain"));
    }

    #[test]
    fn development_tolerates_wildcard_cors() {
        let mut settings = valid_settings();
        settings.cors.allowed_origins = vec!["*".to_owned()];
        settings
            .validate()
            .expect("wildcard is allowed in development");
    }

    #[test]
    fn refresh_tokens_must_outlive_access_tokens() {
        let mut settings = valid_settings();
        settings.auth.refresh_token_ttl_s = settings.auth.access_token_ttl_s;
        let error = settings.validate().expect_err("must fail");
        assert!(error.to_string().contains("longer than"));
    }

    #[test]
    fn secrets_are_redacted_in_debug_output() {
        let mut settings = valid_settings();
        let rendered = format!("{settings:?}");
        assert!(!rendered.contains(&"a".repeat(48)), "{rendered}");
        assert!(rendered.contains("Secret([redacted])"));
    }

    #[test]
    fn environment_parsing_accepts_short_names() {
        assert_eq!("prod".parse::<Environment>(), Ok(Environment::Production));
        assert_eq!("dev".parse::<Environment>(), Ok(Environment::Development));
        assert!("staging-2".parse::<Environment>().is_err());
    }

    #[test]
    fn socket_address_follows_server_settings() {
        let mut settings = Settings::default();
        settings.server.port = 9090;
        assert_eq!(settings.socket_addr().port(), 9090);
    }
}
