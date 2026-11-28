//! Request correlation.
//!
//! Every request gets a [`RequestId`]. It is written into the request span, echoed in the
//! `x-request-id` response header, and available to error reporting — so a client reporting a
//! failure can name one identifier and the operator can find the exact log line.
//!
//! An inbound `x-request-id` is honoured only if it parses as a UUID. Accepting arbitrary text
//! would let a caller inject newlines into structured logs and forge another request's id.

use std::{fmt, str::FromStr};

use axum::http::HeaderName;
use uuid::Uuid;

/// Header used to accept and return a request identifier.
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// Parsed request identifier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct RequestId(Uuid);

impl RequestId {
    /// Generates a fresh identifier.
    pub fn new() -> Self {
        // UUID v4 is random, not time-ordered: request ids must not leak the number of
        // requests served or the clock of the host.
        Self(Uuid::new_v4())
    }

    /// Parses an inbound header value, returning `None` for anything that is not a UUID.
    pub fn from_header(value: &str) -> Option<Self> {
        Uuid::parse_str(value.trim()).ok().map(Self)
    }

    /// Returns the underlying UUID.
    pub fn as_uuid(self) -> Uuid {
        self.0
    }
}

impl Default for RequestId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for RequestId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(&self.0, formatter)
    }
}

impl FromStr for RequestId {
    type Err = uuid::Error;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Uuid::parse_str(value.trim()).map(Self)
    }
}

/// Header name for [`REQUEST_ID_HEADER`], parsed once.
pub fn request_id_header() -> HeaderName {
    HeaderName::from_static(REQUEST_ID_HEADER)
}

/// Builds the span every request is instrumented with.
///
/// `request_id` is recorded as a field rather than embedded in the message so a log query can
/// filter on it exactly.
pub fn request_span(
    request_id: RequestId,
    method: &axum::http::Method,
    path: &str,
) -> tracing::Span {
    tracing::info_span!(
        "http.request",
        request_id = %request_id,
        method = %method,
        path = %path,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_ids_are_unique() {
        assert_ne!(RequestId::new(), RequestId::new());
    }

    #[test]
    fn a_well_formed_header_round_trips() {
        let id = RequestId::new();
        assert_eq!(RequestId::from_header(&id.to_string()), Some(id));
    }

    #[test]
    fn hostile_header_values_are_ignored() {
        assert_eq!(RequestId::from_header("../../etc/passwd"), None);
        assert_eq!(RequestId::from_header("id\ninjected"), None);
        assert_eq!(RequestId::from_header(""), None);
    }

    #[test]
    fn ids_render_as_hyphenated_uuids() {
        let id = RequestId::new();
        assert_eq!(id.to_string().len(), 36);
        assert_eq!(id.to_string().matches('-').count(), 4);
    }
}
