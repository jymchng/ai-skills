//! Database connection management and health probing.

pub mod health;
pub mod pool;

pub use pool::{connect, migrate};
