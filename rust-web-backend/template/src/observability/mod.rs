//! Observability: logging, metrics and request correlation.
//!
//! Three concerns, three modules, one rule: an operator must be able to answer "what happened
//! to request X" from the logs, and "is the service healthy" from the metrics, without reading
//! the source.

pub mod logging;
pub mod metrics;
pub mod tracing;

pub use metrics::{InFlightGuard, Metrics};
pub use tracing::{REQUEST_ID_HEADER, RequestId, request_span};
