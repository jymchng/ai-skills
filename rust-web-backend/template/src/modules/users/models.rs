//! The persisted shape of an account, as *this* module sees it.
//!
//! [`UserRecord`] deliberately has no `password_hash` field. Authentication's row type does,
//! because a login has to verify one; no query in this module selects it, and the struct has
//! nowhere to put it if one did. That is a structural guarantee rather than a convention: the
//! projection in [`super::dto::UserResponse`] cannot leak what it was never given.
//!
//! `role` is kept as the stored `TEXT` rather than parsed here, so a value this build does not
//! understand fails at the boundary that has to decide something (the DTO projection, or the
//! service's authorization check) instead of being defaulted somewhere in the middle.

use sqlx::FromRow;
use time::OffsetDateTime;
use uuid::Uuid;

/// One account, without its credentials.
#[derive(Debug, Clone, FromRow)]
pub struct UserRecord {
    /// Account id, also the `sub` of every token issued to it.
    pub id: Uuid,
    /// Stored email, always the lowercased form of what was registered.
    pub email: String,
    /// Name to show in the UI.
    pub display_name: String,
    /// Stored role name: `user` or `admin`, parsed with [`crate::modules::auth::Role::parse`].
    pub role: String,
    /// Whether the account may authenticate.
    pub is_active: bool,
    /// Creation time, set by the database default.
    pub created_at: OffsetDateTime,
    /// Last write, bumped by the application on every update.
    pub updated_at: OffsetDateTime,
}

/// The columns one update may change.
///
/// Every field is optional because the wire type is a patch: `None` means "leave this column
/// alone", which the repository expresses as `COALESCE($n, column)`. A consequence worth stating
/// is that this module has no way to write `NULL` into a column — and none of the columns it
/// writes is nullable, so there is nothing to express.
#[derive(Debug, Clone, Default)]
pub struct UserChanges {
    /// New stored email, already lowercased by the service.
    pub email: Option<String>,
    /// New display name, already trimmed by the service.
    pub display_name: Option<String>,
    /// New Argon2id hash. Hashing happens in the service, before the transaction opens.
    pub password_hash: Option<String>,
    /// New stored role name.
    pub role: Option<String>,
    /// New active flag.
    pub is_active: Option<bool>,
}

impl UserChanges {
    /// Whether this patch would change nothing.
    ///
    /// The wire type refuses an empty patch before it reaches here; this exists so a future
    /// caller (a migration, a CLI) cannot quietly turn an update into a no-op write that still
    /// bumps `updated_at`.
    pub fn is_empty(&self) -> bool {
        self.email.is_none()
            && self.display_name.is_none()
            && self.password_hash.is_none()
            && self.role.is_none()
            && self.is_active.is_none()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_untouched_patch_is_empty() {
        assert!(UserChanges::default().is_empty());
    }

    #[test]
    fn one_changed_field_makes_a_patch() {
        let changes = UserChanges {
            display_name: Some("Renamed".to_owned()),
            ..UserChanges::default()
        };
        assert!(!changes.is_empty());
    }
}
