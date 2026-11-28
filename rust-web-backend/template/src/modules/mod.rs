//! Feature modules: the parts of the API that a caller can name.
//!
//! Each module owns its own routes, DTOs and persistence; the router in [`crate::http::router`]
//! only mounts them. Nothing here reaches into another module's tables — the one exception is
//! the users module reading the `users` table that authentication also writes, which is
//! deliberate: there is one table and one owner of its shape, and both modules go through the
//! same `users` rows rather than duplicating them.

pub mod auth;
pub mod users;
