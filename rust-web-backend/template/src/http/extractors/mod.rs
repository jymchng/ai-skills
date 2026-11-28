//! Input extractors.
//!
//! Every extractor here rejects with [`crate::errors::ApplicationError`], so a malformed request
//! produces the same problem document as any other failure. That is the whole point: a handler
//! never sees half-parsed input, and a client never sees axum's plain-text rejection bodies.

pub mod pagination;
pub mod validated_json;

pub use pagination::Pagination;
pub use validated_json::ValidatedJson;
