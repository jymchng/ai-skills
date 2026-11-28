//! The application error type and its RFC 9457 rendering.
//!
//! Two invariants hold for every variant:
//!
//! - **The response never contains an internal detail.** No SQL, no filesystem path, no
//!   driver message, no token. `detail` is either absent or written for the API consumer.
//! - **The log always does.** Server-side failures log their source with `tracing::error!`
//!   at the point the response is rendered, so the operator gets what the client must not.
//!
//! Problem `type` values are `urn:problem-type:<slug>` rather than an `https://` URL: a URN
//! is a valid URI, it is stable without owning a domain, and it cannot rot into a 404 that
//! looks like a second failure.

use axum::{
    Json,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;
use utoipa::ToSchema;

use crate::config::ConfigError;

/// Media type RFC 9457 defines for problem documents.
pub const PROBLEM_MEDIA_TYPE: &str = "application/problem+json";

/// Prefix for every problem `type` this service emits.
const PROBLEM_TYPE_PREFIX: &str = "urn:problem-type:";

/// One field-level validation failure.
///
/// `code` is a stable machine token (`"too_long"`, `"required"`); `message` is for humans and
/// may change. Clients branch on `code`, never on `message`.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FieldError {
    /// Dotted path of the offending field, e.g. `email` or `items[0].quantity`.
    pub field: String,
    /// Stable machine-readable reason.
    pub code: String,
    /// Human-readable explanation.
    pub message: String,
}

impl FieldError {
    /// Builds a field error.
    pub fn new(field: impl Into<String>, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            field: field.into(),
            code: code.to_owned(),
            message: message.into(),
        }
    }
}

/// RFC 9457 problem document.
///
/// Only `type`, `title` and `status` are always present. `detail`, `instance` and `errors` are
/// omitted when empty, so a client can rely on their absence meaning "nothing to say".
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ProblemDetails {
    /// Stable problem-type URI.
    #[schema(example = "urn:problem-type:validation")]
    pub r#type: String,
    /// Short, human-readable summary of the problem type.
    pub title: String,
    /// HTTP status code repeated in the body, as RFC 9457 requires.
    pub status: u16,
    /// Explanation specific to this occurrence.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// Request path the problem occurred on.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instance: Option<String>,
    /// Field-level failures, present on validation problems only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errors: Option<Vec<FieldError>>,
}

impl ProblemDetails {
    fn new(status: StatusCode, slug: &str, title: &str, detail: Option<String>) -> Self {
        Self {
            r#type: format!("{PROBLEM_TYPE_PREFIX}{slug}"),
            title: title.to_owned(),
            status: status.as_u16(),
            detail,
            instance: None,
            errors: None,
        }
    }

    /// Records the request path in `instance`.
    pub fn with_instance(mut self, instance: impl Into<String>) -> Self {
        self.instance = Some(instance.into());
        self
    }
}

/// Returns the problem-type URI for a slug, for reuse in documentation and tests.
pub fn problem_type(slug: &str) -> String {
    format!("{PROBLEM_TYPE_PREFIX}{slug}")
}

/// Every way a request can fail.
///
/// Variants are grouped by who needs to act: the client (4xx) or the operator (5xx). A 5xx
/// variant never carries a client-readable `detail`; it carries a source that is logged.
#[derive(Debug, thiserror::Error)]
pub enum ApplicationError {
    /// Configuration rejected at startup. Reaching a handler means validation was bypassed.
    #[error("configuration is invalid")]
    Configuration(#[from] ConfigError),

    /// A SQLx operation failed.
    #[error("database operation failed")]
    Database(#[source] sqlx::Error),

    /// A migration failed, so the schema does not match the code.
    #[error("database migration failed")]
    Migration(#[source] sqlx::migrate::MigrateError),

    /// The addressed resource does not exist, or is not visible to this caller.
    #[error("{resource} not found")]
    NotFound {
        /// Resource name, used in the message: `"user"`, `"refresh token"`.
        resource: &'static str,
    },

    /// The request body parsed but failed validation.
    #[error("request validation failed")]
    Validation {
        /// One entry per offending field.
        errors: Vec<FieldError>,
    },

    /// No usable credentials were presented.
    #[error("authentication required")]
    Unauthenticated {
        /// Why authentication failed, e.g. `"missing bearer token"`.
        reason: &'static str,
    },

    /// The caller is authenticated but not allowed to perform this operation.
    #[error("permission denied")]
    Forbidden {
        /// What was required, e.g. `"admin role"`.
        reason: &'static str,
    },

    /// The request conflicts with current state, usually a unique constraint.
    #[error("resource conflict")]
    Conflict {
        /// Client-readable explanation.
        detail: String,
    },

    /// A rate limit was exceeded.
    #[error("rate limit exceeded")]
    RateLimited {
        /// Seconds the client should wait before retrying.
        retry_after_s: u64,
    },

    /// The request did not finish within its time budget.
    ///
    /// `504`, not `503`: the request reached a working server, and the operator-visible cause is
    /// a handler (or a database round trip) that took too long. `503` would suggest the instance
    /// should be taken out of rotation, which is the wrong response to one slow query.
    #[error("request timed out")]
    Timeout {
        /// The budget that was exceeded, in seconds.
        budget_s: u64,
    },

    /// The request body is larger than this service accepts.
    #[error("payload too large")]
    PayloadTooLarge {
        /// Configured limit, when it is known. `None` when the limit was enforced while reading
        /// a body whose length was never declared, so the number is not available here.
        max_bytes: Option<usize>,
    },

    /// The request body is in a format this endpoint does not read.
    #[error("unsupported media type")]
    UnsupportedMediaType {
        /// Media type the endpoint expects, e.g. `"application/json"`.
        expected: &'static str,
    },

    /// A dependency is temporarily unable to serve traffic.
    #[error("service unavailable")]
    Unavailable {
        /// Which dependency, e.g. `"database"`.
        reason: &'static str,
    },

    /// An unexpected failure. The source is logged and never serialized.
    #[error("internal error")]
    Internal(#[source] anyhow::Error),

    /// The HTTP server itself failed (bind, accept, connection).
    #[error("server error")]
    Server(#[source] std::io::Error),

    /// Telemetry could not be initialised, which is fatal at startup.
    #[error("telemetry initialisation failed: {0}")]
    Telemetry(String),
}

impl ApplicationError {
    /// Wraps any error as an internal failure.
    pub fn internal(source: impl Into<anyhow::Error>) -> Self {
        Self::Internal(source.into())
    }

    /// Builds a validation failure from a non-empty list of field errors.
    pub fn validation(errors: Vec<FieldError>) -> Self {
        Self::Validation { errors }
    }

    /// HTTP status for this failure.
    pub fn status(&self) -> StatusCode {
        match self {
            Self::NotFound { .. } => StatusCode::NOT_FOUND,
            Self::Validation { .. } => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Unauthenticated { .. } => StatusCode::UNAUTHORIZED,
            Self::Forbidden { .. } => StatusCode::FORBIDDEN,
            Self::Conflict { .. } => StatusCode::CONFLICT,
            Self::RateLimited { .. } => StatusCode::TOO_MANY_REQUESTS,
            Self::Timeout { .. } => StatusCode::GATEWAY_TIMEOUT,
            Self::PayloadTooLarge { .. } => StatusCode::PAYLOAD_TOO_LARGE,
            Self::UnsupportedMediaType { .. } => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::Unavailable { .. } => StatusCode::SERVICE_UNAVAILABLE,
            Self::Configuration(_)
            | Self::Database(_)
            | Self::Migration(_)
            | Self::Internal(_)
            | Self::Server(_)
            | Self::Telemetry(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    /// Stable slug used in the problem-type URI.
    pub fn slug(&self) -> &'static str {
        match self {
            Self::Configuration(_) => "configuration",
            Self::Database(_) => "database",
            Self::Migration(_) => "migration",
            Self::NotFound { .. } => "not-found",
            Self::Validation { .. } => "validation",
            Self::Unauthenticated { .. } => "unauthenticated",
            Self::Forbidden { .. } => "forbidden",
            Self::Conflict { .. } => "conflict",
            Self::RateLimited { .. } => "rate-limited",
            Self::Timeout { .. } => "timeout",
            Self::PayloadTooLarge { .. } => "payload-too-large",
            Self::UnsupportedMediaType { .. } => "unsupported-media-type",
            Self::Unavailable { .. } => "unavailable",
            Self::Internal(_) => "internal",
            Self::Server(_) => "server",
            Self::Telemetry(_) => "telemetry",
        }
    }

    /// Short, stable title for the problem type.
    pub fn title(&self) -> &'static str {
        match self {
            Self::Configuration(_) => "Service misconfigured",
            Self::Database(_) => "Database failure",
            Self::Migration(_) => "Schema out of date",
            Self::NotFound { .. } => "Resource not found",
            Self::Validation { .. } => "Request validation failed",
            Self::Unauthenticated { .. } => "Authentication required",
            Self::Forbidden { .. } => "Permission denied",
            Self::Conflict { .. } => "Resource conflict",
            Self::RateLimited { .. } => "Too many requests",
            Self::Timeout { .. } => "Request timed out",
            Self::PayloadTooLarge { .. } => "Payload too large",
            Self::UnsupportedMediaType { .. } => "Unsupported media type",
            Self::Unavailable { .. } => "Service unavailable",
            Self::Internal(_) => "Internal error",
            Self::Server(_) => "Server error",
            Self::Telemetry(_) => "Telemetry failure",
        }
    }

    /// Client-readable detail, or `None` when saying more would help an attacker.
    pub fn detail(&self) -> Option<String> {
        match self {
            Self::NotFound { resource } => Some(format!("No {resource} matches this request.")),
            Self::Validation { errors } => {
                Some(format!("{} field(s) failed validation.", errors.len()))
            },
            Self::Unauthenticated { reason } => Some((*reason).to_owned()),
            Self::Forbidden { reason } => Some((*reason).to_owned()),
            Self::Conflict { detail } => Some(detail.clone()),
            Self::RateLimited { retry_after_s } => {
                Some(format!("Retry after {retry_after_s} second(s)."))
            },
            Self::Unavailable { reason } => {
                Some(format!("The {reason} dependency is not available."))
            },
            // Deliberately silent: these are the variants that could leak internals.
            Self::Configuration(_)
            | Self::Database(_)
            | Self::Migration(_)
            | Self::Internal(_)
            | Self::Server(_)
            | Self::Telemetry(_) => None,
        }
    }

    /// Renders the problem document without an `instance`.
    pub fn problem(&self) -> ProblemDetails {
        let mut problem =
            ProblemDetails::new(self.status(), self.slug(), self.title(), self.detail());
        if let Self::Validation { errors } = self {
            problem.errors = Some(errors.clone());
        }
        problem
    }

    /// Emits the failure at the level an operator needs, without the response-visible detail.
    fn log(&self) {
        match self {
            Self::Database(source) => {
                tracing::error!(error = %source, "database operation failed");
            },
            Self::Migration(source) => {
                tracing::error!(error = %source, "database migration failed");
            },
            Self::Internal(source) => {
                tracing::error!(error = %source, "unhandled internal error");
            },
            Self::Server(source) => {
                tracing::error!(error = %source, "http server failure");
            },
            Self::Configuration(source) => {
                tracing::error!(error = %source, "configuration rejected");
            },
            Self::Telemetry(source) => {
                tracing::error!(error = %source, "telemetry initialisation failed");
            },
            Self::NotFound { .. }
            | Self::Validation { .. }
            | Self::Unauthenticated { .. }
            | Self::Forbidden { .. }
            | Self::Conflict { .. }
            | Self::RateLimited { .. }
            | Self::Timeout { .. }
            | Self::PayloadTooLarge { .. }
            | Self::UnsupportedMediaType { .. }
            | Self::Unavailable { .. } => {
                tracing::debug!(status = self.status().as_u16(), "request rejected");
            },
        }
    }
}

impl IntoResponse for ApplicationError {
    fn into_response(self) -> Response {
        self.log();

        let status = self.status();
        let problem = self.problem();
        let rate_limit = match &self {
            Self::RateLimited { retry_after_s } => Some(*retry_after_s),
            _ => None,
        };

        let json = serde_json::to_vec(&problem).unwrap_or_else(|_| {
            // Serialization of a handful of strings cannot fail except through a bug in the
            // type itself; if it somehow does, answer with a minimal valid problem document
            // rather than an empty body.
            br#"{"type":"urn:problem-type:internal","title":"Internal error","status":500}"#
                .to_vec()
        });

        let mut response = (status, json).into_response();
        let headers = response.headers_mut();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static(PROBLEM_MEDIA_TYPE),
        );
        if status == StatusCode::UNAUTHORIZED {
            // RFC 7235 requires a challenge on 401; the scheme is part of the API contract.
            headers.insert(
                header::WWW_AUTHENTICATE,
                HeaderValue::from_static("Bearer realm=\"api\""),
            );
        }
        if let Some(retry_after) = rate_limit {
            if let Ok(value) = HeaderValue::from_str(&retry_after.to_string()) {
                headers.insert(header::RETRY_AFTER, value);
            }
        }
        response
    }
}

impl From<sqlx::Error> for ApplicationError {
    fn from(source: sqlx::Error) -> Self {
        if let sqlx::Error::Database(database_error) = &source {
            // 23505 is `unique_violation`: the one driver error that maps cleanly onto HTTP
            // 409 without guessing. Everything else stays a server-side failure.
            if database_error.code().as_deref() == Some("23505") {
                return Self::Conflict {
                    detail: "A resource with these unique values already exists.".to_owned(),
                };
            }
        }
        Self::Database(source)
    }
}

impl From<anyhow::Error> for ApplicationError {
    fn from(source: anyhow::Error) -> Self {
        Self::Internal(source)
    }
}

impl From<std::io::Error> for ApplicationError {
    fn from(source: std::io::Error) -> Self {
        Self::Server(source)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;

    #[test]
    fn validation_errors_are_422_with_a_field_list() {
        let error = ApplicationError::validation(vec![
            FieldError::new("email", "invalid_format", "must be an email address"),
            FieldError::new("display_name", "too_long", "must be at most 80 characters"),
        ]);
        assert_eq!(error.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let problem = error.problem();
        assert_eq!(problem.r#type, "urn:problem-type:validation");
        assert_eq!(problem.errors.as_ref().map(Vec::len), Some(2));
    }

    #[test]
    fn internal_errors_never_expose_their_source() {
        let error = ApplicationError::internal(anyhow::anyhow!("connection string leaked here"));
        let rendered = serde_json::to_string(&error.problem()).expect("serializable");
        assert!(!rendered.contains("connection string"), "{rendered}");
        assert!(error.detail().is_none());
    }

    #[test]
    fn database_errors_are_500_and_silent() {
        let error = ApplicationError::Database(sqlx::Error::PoolTimedOut);
        assert_eq!(error.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert!(error.detail().is_none());
    }

    #[tokio::test]
    async fn problem_responses_use_the_problem_json_media_type() {
        let response = ApplicationError::NotFound { resource: "user" }.into_response();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            response
                .headers()
                .get(header::CONTENT_TYPE)
                .map(HeaderValue::as_bytes),
            Some(PROBLEM_MEDIA_TYPE.as_bytes())
        );
        let body = to_bytes(response.into_body(), 8_192).await.expect("body");
        let parsed: serde_json::Value = serde_json::from_slice(&body).expect("json");
        assert_eq!(parsed["type"], "urn:problem-type:not-found");
        assert_eq!(parsed["status"], 404);
    }

    #[tokio::test]
    async fn unauthorized_responses_carry_a_bearer_challenge() {
        let response = ApplicationError::Unauthenticated {
            reason: "missing bearer token",
        }
        .into_response();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            response
                .headers()
                .get(header::WWW_AUTHENTICATE)
                .map(HeaderValue::as_bytes),
            Some(b"Bearer realm=\"api\"".as_slice())
        );
    }

    #[tokio::test]
    async fn rate_limited_responses_carry_retry_after() {
        let response = ApplicationError::RateLimited { retry_after_s: 7 }.into_response();
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            response
                .headers()
                .get(header::RETRY_AFTER)
                .map(HeaderValue::as_bytes),
            Some(b"7".as_slice())
        );
    }

    #[test]
    fn a_timeout_is_504_and_states_the_budget() {
        let error = ApplicationError::Timeout { budget_s: 10 };
        assert_eq!(error.status(), StatusCode::GATEWAY_TIMEOUT);
        assert_eq!(
            error.detail().as_deref(),
            Some("The request did not complete within 10 second(s).")
        );
    }

    #[test]
    fn an_oversized_body_is_413_and_states_the_limit() {
        let error = ApplicationError::PayloadTooLarge {
            max_bytes: Some(1_048_576),
        };
        assert_eq!(error.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(error.slug(), "payload-too-large");
        assert_eq!(
            error.detail().as_deref(),
            Some("The request body must be at most 1048576 bytes.")
        );
    }

    #[test]
    fn an_oversized_body_without_a_known_limit_still_explains_itself() {
        let error = ApplicationError::PayloadTooLarge { max_bytes: None };
        assert_eq!(
            error.detail().as_deref(),
            Some("The request body is too large.")
        );
    }

    #[test]
    fn an_unsupported_media_type_states_what_is_expected() {
        let error = ApplicationError::UnsupportedMediaType {
            expected: "application/json",
        };
        assert_eq!(error.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(
            error.detail().as_deref(),
            Some("The request body must be application/json.")
        );
    }

    #[test]
    fn unknown_problem_slugs_are_always_urn_qualified() {
        assert_eq!(problem_type("validation"), "urn:problem-type:validation");
    }
}
