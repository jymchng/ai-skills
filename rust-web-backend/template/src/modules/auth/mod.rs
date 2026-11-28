//! Authentication and authorisation.
//!
//! # The model
//!
//! - **Passwords** are stored as Argon2id hashes with the parameters from configuration, never
//!   as anything reversible, and hashing runs on a blocking thread because 19 MiB and two
//!   iterations is tens of milliseconds of CPU that must not stall a runtime worker.
//! - **Access tokens** are short-lived JWTs (15 minutes by default) carrying the user id and
//!   role. Verifying one is a signature check and a handful of claim checks: no database round
//!   trip on the hot path.
//! - **Refresh tokens** are also JWTs, distinguished by a `typ` claim and much longer-lived. Each
//!   one has a `jti` recorded in `refresh_tokens`, which is what makes revocation possible: a
//!   signed token can be rejected because its row is gone or marked revoked.
//! - **Rotation with reuse detection.** Refreshing revokes the presented token and issues a new
//!   one in the same `family_id`. Presenting an already-revoked token means the token leaked, so
//!   the whole family is revoked — the legitimate client is logged out, and so is the attacker.
//!
//! # What this module deliberately does not do
//!
//! - It does not re-check the user on every request. A role change or a disabled account takes
//!   effect when the access token expires, at most one TTL later. The alternative — a database
//!   read on every request — is a cost every caller would pay for an event that is rare.
//! - It does not accept a role from the client. Registration always creates a `user`; promotion
//!   is an administrative action, not a field in a request body.
//! - It does not store access tokens. They are stateless, so "log out everywhere" is a family
//!   revocation plus waiting for the access TTL.

mod dto;
mod handlers;
// `pub(crate)`, not private: the users module creates accounts too, and a password that an
// administrator sets must be hashed by the same code that hashes a registration — a second
// Argon2 configuration is a second set of parameters to keep in step.
pub(crate) mod password;
mod principal;
mod role;
mod routes;
mod service;
mod store;
mod tokens;

pub use dto::{LoginRequest, RegisterRequest, TokenPair, UserResponse};
pub use handlers::{login, logout, me, refresh, register};
pub use principal::{AdminUser, AuthUser, Principal};
pub use role::{Role, UnknownRole};
pub use routes::routes;
pub use service::AuthService;
pub use store::{RefreshTokenRow, UserRow};
pub use tokens::{Claims, TokenIssuer, TokenType};

// Not part of the public API, but shared inside the crate: one definition of how an email is
// stored, so a registration and an administrator-created account cannot disagree about case or
// surrounding whitespace.
pub(crate) use service::normalise_email;
