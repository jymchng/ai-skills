//! Error types and the HTTP representation of failure.
//!
//! [`ApplicationError`] is the single error type handlers return. It distinguishes *what the
//! client is told* from *what the operator is told*: the response is an RFC 9457 problem
//! document with a stable type and no internal detail, while the log line carries the SQLx or
//! IO source that caused it.

mod application_error;

pub use application_error::{ApplicationError, FieldError, ProblemDetails, problem_type};
