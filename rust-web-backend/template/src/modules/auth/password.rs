//! Argon2id password hashing.
//!
//! Two properties this module exists to keep:
//!
//! - **Hashing is slow on purpose.** The parameters come from configuration (19 MiB, 2
//!   iterations, 1 lane by default), which is tens of milliseconds per hash. That work runs on
//!   `spawn_blocking`: doing it on a runtime worker would stall every other request that worker
//!   is driving, and Argon2 has no `.await` point at which to yield.
//! - **A failed lookup costs the same as a wrong password.** [`burn`] hashes a password and
//!   throws the result away, so "no such account" and "wrong password" take indistinguishable
//!   time and return the same error. Without it, response time tells an attacker which addresses
//!   are registered.
//!
//! The hash string includes the salt and the parameters, so raising the cost later does not
//! invalidate existing hashes: verification reads the parameters from the stored value.

use std::sync::Arc;

use argon2::{
    Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version,
    password_hash::{SaltString, rand_core::OsRng},
};

use crate::{config::Settings, errors::ApplicationError};

/// Hashes a password with a fresh random salt.
///
/// The password is moved into the blocking task and never logged: `ApplicationError` messages
/// here describe the hasher, not the input.
pub async fn hash(settings: Arc<Settings>, password: String) -> Result<String, ApplicationError> {
    tokio::task::spawn_blocking(move || {
        let salt = SaltString::generate(&mut OsRng);

        hasher(&settings)?
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
            .map_err(|error| {
                // Parameters are validated at startup, so this is either an OOM or a bug.
                ApplicationError::internal(anyhow::anyhow!("password hashing failed: {error}"))
            })
    })
    .await
    .map_err(|error| {
        ApplicationError::internal(anyhow::anyhow!("password hashing task failed: {error}"))
    })?
}

/// Checks a password against a stored hash.
///
/// `Ok(false)` means "did not match". An error means the stored value could not be parsed or the
/// hasher could not run, which is a server-side problem rather than a rejected credential.
pub async fn verify(
    settings: Arc<Settings>,
    password: String,
    stored_hash: String,
) -> Result<bool, ApplicationError> {
    tokio::task::spawn_blocking(move || {
        let parsed = PasswordHash::new(&stored_hash).map_err(|error| {
            ApplicationError::internal(anyhow::anyhow!(
                "stored password hash is malformed: {error}"
            ))
        })?;

        // A mismatch is an error from the `password-hash` API; it is not a server failure, so it
        // is flattened to `false` here and turned into a 401 by the caller.
        Ok(hasher(&settings)?
            .verify_password(password.as_bytes(), &parsed)
            .is_ok())
    })
    .await
    .map_err(|error| {
        ApplicationError::internal(anyhow::anyhow!(
            "password verification task failed: {error}"
        ))
    })?
}

/// Spends the same time as a verification on a password nobody will check.
///
/// Called when the email is unknown, so the login endpoint takes the same time whether or not the
/// account exists. The hash is discarded: there is nothing to compare against.
pub async fn burn(settings: Arc<Settings>, password: String) -> Result<(), ApplicationError> {
    hash(settings, password).await.map(|_| ())
}

/// Builds the hasher from configuration.
fn hasher(settings: &Settings) -> Result<Argon2<'static>, ApplicationError> {
    let params = Params::new(
        settings.auth.argon2_memory_kib,
        settings.auth.argon2_iterations,
        settings.auth.argon2_parallelism,
        None,
    )
    .map_err(|error| {
        ApplicationError::internal(anyhow::anyhow!("invalid Argon2 parameters: {error}"))
    })?;

    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> Arc<Settings> {
        Arc::new(Settings::default())
    }

    #[tokio::test]
    async fn a_hash_verifies_against_its_own_password() {
        let hash = hash(settings(), "correct horse battery staple".to_owned())
            .await
            .expect("hash");

        assert!(
            verify(settings(), "correct horse battery staple".to_owned(), hash)
                .await
                .expect("verify")
        );
    }

    #[tokio::test]
    async fn a_different_password_does_not_verify() {
        let hash = hash(settings(), "correct horse battery staple".to_owned())
            .await
            .expect("hash");

        assert!(
            !verify(settings(), "wrong horse battery staple".to_owned(), hash)
                .await
                .expect("verify")
        );
    }

    #[tokio::test]
    async fn the_same_password_hashes_differently_every_time() {
        let first = hash(settings(), "same password".to_owned())
            .await
            .expect("hash");
        let second = hash(settings(), "same password".to_owned())
            .await
            .expect("hash");

        // Distinct salts, or a stolen table would reveal which accounts share a password.
        assert_ne!(first, second);
    }

    #[tokio::test]
    async fn the_stored_form_is_argon2id_and_carries_its_parameters() {
        let hash = hash(settings(), "correct horse battery staple".to_owned())
            .await
            .expect("hash");

        assert!(hash.starts_with("$argon2id$v=19$"), "{hash}");
        assert!(hash.contains("m=19456,t=2,p=1"), "{hash}");
        // The password itself is nowhere in the stored value.
        assert!(!hash.contains("horse"));
    }

    #[tokio::test]
    async fn a_malformed_stored_hash_is_a_server_error_not_a_rejection() {
        let error = verify(settings(), "whatever".to_owned(), "not a hash".to_owned())
            .await
            .expect_err("should not verify");

        assert_eq!(
            error.status(),
            axum::http::StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[tokio::test]
    async fn burning_a_password_succeeds_and_returns_nothing() {
        burn(settings(), "irrelevant".to_owned())
            .await
            .expect("burn");
    }
}
