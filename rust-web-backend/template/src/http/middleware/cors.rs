//! CORS, driven entirely by configuration.
//!
//! The layer is installed only when at least one origin is configured. An API that only talks to
//! other services should install no CORS layer at all: absence is a stronger statement than an
//! allow-list nobody matches.
//!
//! Credentials are never allowed, so a wildcard origin cannot be combined with cookies. A
//! wildcard is rejected in production by [`crate::config::Settings::validate`]; outside
//! production it is convenient and is passed through to `Access-Control-Allow-Origin: *`.
//!
//! Because this layer sits outside [`super::timeout`] and outside the handlers, its headers are
//! also present on error responses — including `504` and `429` — which is what lets a
//! browser-side caller read the problem document instead of seeing an opaque network error.

use std::time::Duration;

use axum::http::{HeaderName, HeaderValue, Method, header};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::config::Settings;

/// How long a browser may cache the preflight result.
const PREFLIGHT_MAX_AGE: Duration = Duration::from_secs(600);

/// Builds the layer, or `None` when no origin is configured.
///
/// Unparseable origins are dropped rather than panicking. They cannot occur in a validated
/// configuration: [`crate::config::Settings::validate`] rejects any origin that is not visible
/// ASCII, and a header value is exactly that.
pub fn layer(settings: &Settings) -> Option<CorsLayer> {
    let origins: Vec<HeaderValue> = settings
        .cors
        .allowed_origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();

    if origins.is_empty() {
        return None;
    }

    let wildcard = origins.iter().any(|origin| origin.as_bytes() == b"*");
    let allow_origin = if wildcard {
        AllowOrigin::any()
    } else {
        AllowOrigin::list(origins)
    };

    Some(
        CorsLayer::new()
            .allow_origin(allow_origin)
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PUT,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers([
                header::ACCEPT,
                header::AUTHORIZATION,
                header::CONTENT_TYPE,
                HeaderName::from_static("x-request-id"),
            ])
            // Without `expose_headers` a browser script cannot read these, which would make the
            // request identifier and the retry hint invisible to the only caller that needs them.
            .expose_headers([
                HeaderName::from_static("x-request-id"),
                header::LOCATION,
                header::RETRY_AFTER,
            ])
            .max_age(PREFLIGHT_MAX_AGE),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Settings;

    #[test]
    fn no_configured_origin_means_no_layer() {
        let settings = Settings::default();
        assert!(layer(&settings).is_none());
    }

    #[test]
    fn a_configured_origin_produces_a_layer() {
        let mut settings = Settings::default();
        settings.cors.allowed_origins = vec!["https://example.test".to_owned()];
        assert!(layer(&settings).is_some());
    }

    #[test]
    fn an_unparseable_origin_is_dropped_rather_than_panicking() {
        let mut settings = Settings::default();
        settings.cors.allowed_origins = vec!["not a header value\n".to_owned()];
        assert!(layer(&settings).is_none());
    }
}
