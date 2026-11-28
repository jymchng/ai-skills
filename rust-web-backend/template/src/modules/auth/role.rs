//! The role a caller holds.
//!
//! Three-valued privileges, not a list: `admin` may do everything `user` may do, and a guard is
//! a comparison rather than a set lookup. A per-permission model is the right answer when
//! permissions are data (a table of grants); with two roles it would be ceremony, and the
//! ordering is the part that must not be got wrong.

use std::{fmt, str::FromStr};

use serde::{Deserialize, Serialize};

/// What a caller is allowed to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Owns their own resources.
    User,
    /// May act on any resource.
    Admin,
}

impl Role {
    /// Name used in the database, in tokens and in JSON.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Admin => "admin",
        }
    }

    /// Parses a stored role name, returning `None` for anything unknown.
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "user" => Some(Self::User),
            "admin" => Some(Self::Admin),
            _ => None,
        }
    }

    /// Whether this role includes everything `required` allows.
    pub fn allows(self, required: Self) -> bool {
        self >= required
    }
}

impl fmt::Display for Role {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

impl FromStr for Role {
    type Err = UnknownRole;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Self::parse(value).ok_or_else(|| UnknownRole(value.to_owned()))
    }
}

/// A stored role that this build does not know about.
///
/// Reaching this means the database contains a value the code cannot interpret — usually a
/// migration that added a role without a deploy. It is an error rather than a default, because
/// silently treating an unknown role as `user` would downgrade a privileged account, and
/// treating it as `admin` would escalate one.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("unknown role {0:?}")]
pub struct UnknownRole(pub String);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admin_includes_everything_user_allows() {
        assert!(Role::Admin.allows(Role::Admin));
        assert!(Role::Admin.allows(Role::User));
        assert!(Role::User.allows(Role::User));
    }

    #[test]
    fn user_does_not_include_admin() {
        assert!(!Role::User.allows(Role::Admin));
    }

    #[test]
    fn names_round_trip_through_the_database_form() {
        for role in [Role::User, Role::Admin] {
            assert_eq!(Role::parse(role.as_str()), Some(role));
            assert_eq!(role.to_string(), role.as_str());
        }
    }

    #[test]
    fn an_unknown_stored_role_is_an_error_not_a_default() {
        assert_eq!(Role::parse("superuser"), None);
        assert!("superuser".parse::<Role>().is_err());
    }

    #[test]
    fn json_uses_the_lowercase_names() {
        assert_eq!(
            serde_json::to_string(&Role::Admin).expect("serializable"),
            "\"admin\""
        );
        assert_eq!(
            serde_json::from_str::<Role>("\"user\"").expect("deserializable"),
            Role::User
        );
    }
}
