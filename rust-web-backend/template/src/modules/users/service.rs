//! The rules of account management, independent of HTTP.
//!
//! # Where each decision lives
//!
//! - **Authorization** is a handful of pure functions at the bottom of this file. They take a
//!   [`Principal`], an id and a patch, and they read no database — which is why they are unit
//!   tested without one. A rule that is only reachable through SQL is a rule that is only tested
//!   when a database happens to be up.
//! - **Transaction boundaries** belong here, not in the handlers and not in the repository. Two
//!   operations need one because they decide from current state and then write: `update` and
//!   `delete`, both of which must not remove the last active administrator. `create` and `get`
//!   are single statements, and a single statement is already atomic — wrapping it in `BEGIN`
//!   would suggest a guarantee that is not being bought.
//! - **Hashing** happens before the transaction opens. Argon2 takes tens of milliseconds of CPU
//!   on a blocking thread, and holding a row lock for that long would serialise every other
//!   update of the same account behind work that does not depend on the row.
//!
//! # Why "the last active administrator" is a rule at all
//!
//! Every authorization check in this template asks whether the caller is an admin. If a
//! deployment reaches zero active admins, no request can ever pass that check again and the only
//! way back in is a manual `UPDATE` against production. The rule is enforced under the row lock
//! that the write already needs, so two simultaneous demotions cannot both observe "two".

use std::sync::Arc;

use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    config::Settings,
    errors::ApplicationError,
    http::{extractors::Pagination, responses::Collection},
    modules::auth::{Principal, Role, normalise_email, password},
    state::AppState,
};

use super::{
    dto::{CreateUserRequest, UpdateUserRequest, UserResponse},
    errors,
    models::{UserChanges, UserRecord},
    repository,
};

/// Account management: list, read, create, update, delete.
#[derive(Debug, Clone)]
pub struct UsersService {
    settings: Arc<Settings>,
    pool: PgPool,
}

impl UsersService {
    /// Builds the service from request state.
    ///
    /// One per request, like [`crate::modules::auth::AuthService`]: it holds two `Arc`s and a
    /// pool handle, so constructing it is cheaper than the lifetime of a shared field.
    pub fn new(state: &AppState) -> Self {
        Self {
            settings: state.settings_arc(),
            pool: state.database().clone(),
        }
    }

    /// One page of accounts, newest first.
    ///
    /// Admin-only: the page exposes every account's email address, and an authenticated `user`
    /// has no legitimate need for the customer list.
    pub async fn list(
        &self,
        principal: &Principal,
        pagination: Pagination,
    ) -> Result<Collection<UserResponse>, ApplicationError> {
        principal.require(Role::Admin)?;

        let mut connection = self.pool.acquire().await?;
        let total = repository::count(&mut connection).await?;
        let records = repository::list(
            &mut connection,
            pagination.sql_limit(),
            pagination.sql_offset(),
        )
        .await?;

        let mut items = Vec::with_capacity(records.len());
        for record in &records {
            items.push(UserResponse::from_record(record)?);
        }

        Ok(Collection::new(items, pagination, total))
    }

    /// One account by id: the caller's own, or any of them for an admin.
    pub async fn get(
        &self,
        principal: &Principal,
        id: Uuid,
    ) -> Result<UserResponse, ApplicationError> {
        let mut connection = self.pool.acquire().await?;

        let Some(record) = repository::find_by_id(&mut connection, id).await? else {
            return Err(errors::user_not_found());
        };

        check_read_policy(principal, record.id)?;
        UserResponse::from_record(&record)
    }

    /// Creates an account on an administrator's behalf.
    ///
    /// The password is hashed before the insert, so the cleartext exists only as a moved-in
    /// `String` inside the service for the length of one call.
    pub async fn create(
        &self,
        principal: &Principal,
        request: CreateUserRequest,
    ) -> Result<UserResponse, ApplicationError> {
        principal.require(Role::Admin)?;

        let email = normalise_email(&request.email);
        let role = request.role.unwrap_or(Role::User);
        let is_active = request.is_active.unwrap_or(true);
        let display_name = request.display_name.trim().to_owned();

        let password_hash = password::hash(Arc::clone(&self.settings), request.password).await?;

        let mut connection = self.pool.acquire().await?;
        let record = repository::insert(
            &mut connection,
            Uuid::new_v4(),
            &email,
            &password_hash,
            &display_name,
            role.as_str(),
            is_active,
        )
        .await?;

        tracing::info!(user_id = %record.id, role = %role, "account created");
        UserResponse::from_record(&record)
    }

    /// Applies a patch to an account.
    ///
    /// Order matters and is deliberate: authorization and hashing happen before the transaction
    /// opens, so a rejected request costs no lock and an expensive hash does not extend one.
    pub async fn update(
        &self,
        principal: &Principal,
        id: Uuid,
        request: UpdateUserRequest,
    ) -> Result<UserResponse, ApplicationError> {
        check_update_policy(principal, id, &request)?;

        let password_hash = match request.password.as_deref() {
            Some(cleartext) => {
                Some(password::hash(Arc::clone(&self.settings), cleartext.to_owned()).await?)
            },
            None => None,
        };

        let changes = UserChanges {
            email: request.email.as_deref().map(normalise_email),
            display_name: request
                .display_name
                .as_deref()
                .map(|name| name.trim().to_owned()),
            password_hash,
            role: request.role.map(|role| role.as_str().to_owned()),
            is_active: request.is_active,
        };

        let mut transaction = self.pool.begin().await?;

        let Some(current) = repository::lock_by_id(&mut transaction, id).await? else {
            return Err(errors::user_not_found());
        };

        if would_remove_active_admin(&current, &request)? {
            let remaining = repository::count_active_admins(&mut transaction).await?;
            if remaining <= 1 {
                return Err(errors::last_admin_protected());
            }
        }

        let Some(record) = repository::update(&mut transaction, id, &changes).await? else {
            // The row was locked and read moments ago, so this needs the row to have been deleted
            // concurrently by a transaction that held the lock first.
            return Err(errors::user_not_found());
        };

        transaction.commit().await?;
        tracing::info!(user_id = %id, "account updated");

        UserResponse::from_record(&record)
    }

    /// Deletes an account, and with it every refresh token it holds.
    pub async fn delete(&self, principal: &Principal, id: Uuid) -> Result<(), ApplicationError> {
        check_delete_policy(principal, id)?;

        let mut transaction = self.pool.begin().await?;

        let Some(current) = repository::lock_by_id(&mut transaction, id).await? else {
            return Err(errors::user_not_found());
        };

        if is_active_admin(&current)? {
            let remaining = repository::count_active_admins(&mut transaction).await?;
            if remaining <= 1 {
                return Err(errors::last_admin_protected());
            }
        }

        if !repository::delete(&mut transaction, id).await? {
            return Err(errors::user_not_found());
        }

        transaction.commit().await?;
        tracing::info!(user_id = %id, "account deleted");

        Ok(())
    }
}

/// Reading is allowed for the account itself and for administrators.
fn check_read_policy(principal: &Principal, id: Uuid) -> Result<(), ApplicationError> {
    principal.may_act_on(id)
}

/// Writing is allowed for the account itself and for administrators, field by field.
///
/// The two restrictions that a plain ownership check would miss:
///
/// - `role` and `is_active` are administrative. Allowing them from the account itself would let
///   any user promote themselves — the single most valuable bug in an RBAC system.
/// - `password` is owner-only even for administrators. An admin who can set another account's
///   password can then log in as that account, so the role check alone would be an impersonation
///   feature with a nice name.
fn check_update_policy(
    principal: &Principal,
    id: Uuid,
    request: &UpdateUserRequest,
) -> Result<(), ApplicationError> {
    principal.may_act_on(id)?;

    let wants_admin_fields = request.role.is_some() || request.is_active.is_some();
    if wants_admin_fields && !principal.is_allowed(Role::Admin) {
        return Err(errors::admin_role_required());
    }

    let changes_password = request.password.is_some();
    if changes_password && principal.user_id() != id {
        return Err(errors::password_is_owner_only());
    }

    Ok(())
}

/// Deleting is allowed for the account itself and for administrators.
fn check_delete_policy(principal: &Principal, id: Uuid) -> Result<(), ApplicationError> {
    principal.may_act_on(id)
}

/// Whether the row is an account that can currently administer the deployment.
fn is_active_admin(record: &UserRecord) -> Result<bool, ApplicationError> {
    Ok(record.is_active && stored_role(record)? == Role::Admin)
}

/// Whether this patch would take an active administrator out of the administrator set.
///
/// Re-activating an inactive admin is the opposite case and is not flagged: it increases the
/// number of administrators, so there is nothing to protect.
fn would_remove_active_admin(
    record: &UserRecord,
    request: &UpdateUserRequest,
) -> Result<bool, ApplicationError> {
    if !is_active_admin(record)? {
        return Ok(false);
    }

    let demoted = matches!(request.role, Some(role) if role != Role::Admin);
    let deactivated = matches!(request.is_active, Some(false));

    Ok(demoted || deactivated)
}

/// Parses the stored role, failing closed on a value this build does not know.
fn stored_role(record: &UserRecord) -> Result<Role, ApplicationError> {
    Role::parse(&record.role).ok_or_else(|| {
        ApplicationError::internal(anyhow::anyhow!(
            "stored role {:?} is not one this build understands",
            record.role
        ))
    })
}

#[cfg(test)]
mod tests {
    use axum::http::StatusCode;
    use time::OffsetDateTime;

    use super::*;

    fn admin_id() -> Uuid {
        Uuid::from_u128(0x1111_1111_1111_1111_1111_1111_1111_1111)
    }

    fn user_id() -> Uuid {
        Uuid::from_u128(0x2222_2222_2222_2222_2222_2222_2222_2222)
    }

    fn other_id() -> Uuid {
        Uuid::from_u128(0x3333_3333_3333_3333_3333_3333_3333_3333)
    }

    fn principal(user_id: Uuid, role: Role) -> Principal {
        Principal::from_claims(user_id, role, Uuid::nil())
    }

    fn record(id: Uuid, role: &str, is_active: bool) -> UserRecord {
        UserRecord {
            id,
            email: "someone@example.test".to_owned(),
            display_name: "Some One".to_owned(),
            role: role.to_owned(),
            is_active,
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        }
    }

    fn rename() -> UpdateUserRequest {
        UpdateUserRequest {
            display_name: Some("New Name".to_owned()),
            ..UpdateUserRequest::default()
        }
    }

    #[test]
    fn an_account_may_read_its_own_record() {
        check_read_policy(&principal(user_id(), Role::User), user_id()).expect("own record");
    }

    #[test]
    fn an_account_may_not_read_someone_elses_record() {
        let error = check_read_policy(&principal(user_id(), Role::User), other_id())
            .expect_err("foreign record");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn an_admin_may_read_any_record() {
        check_read_policy(&principal(admin_id(), Role::Admin), other_id()).expect("admin read");
    }

    #[test]
    fn an_account_may_rename_itself() {
        check_update_policy(&principal(user_id(), Role::User), user_id(), &rename())
            .expect("rename");
    }

    #[test]
    fn an_account_may_not_rename_someone_else() {
        let error = check_update_policy(&principal(user_id(), Role::User), other_id(), &rename())
            .expect_err("foreign write");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn a_user_may_not_send_a_role_and_promote_themselves() {
        let request = UpdateUserRequest {
            role: Some(Role::Admin),
            ..UpdateUserRequest::default()
        };

        let error = check_update_policy(&principal(user_id(), Role::User), user_id(), &request)
            .expect_err("self-promotion");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn a_user_may_not_send_the_active_flag() {
        let request = UpdateUserRequest {
            is_active: Some(true),
            ..UpdateUserRequest::default()
        };

        let error = check_update_policy(&principal(user_id(), Role::User), user_id(), &request)
            .expect_err("administrative field");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn an_admin_may_change_another_accounts_role() {
        let request = UpdateUserRequest {
            role: Some(Role::Admin),
            ..UpdateUserRequest::default()
        };

        check_update_policy(&principal(admin_id(), Role::Admin), user_id(), &request)
            .expect("promotion by an admin");
    }

    #[test]
    fn an_admin_may_not_set_another_accounts_password() {
        let request = UpdateUserRequest {
            password: Some("correct horse battery staple".to_owned()),
            ..UpdateUserRequest::default()
        };

        let error = check_update_policy(&principal(admin_id(), Role::Admin), user_id(), &request)
            .expect_err("impersonation");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn an_account_may_set_its_own_password() {
        let request = UpdateUserRequest {
            password: Some("correct horse battery staple".to_owned()),
            ..UpdateUserRequest::default()
        };

        check_update_policy(&principal(user_id(), Role::User), user_id(), &request)
            .expect("own password");
    }

    #[test]
    fn demoting_an_active_admin_is_a_last_admin_risk() {
        let request = UpdateUserRequest {
            role: Some(Role::User),
            ..UpdateUserRequest::default()
        };

        assert!(
            would_remove_active_admin(&record(admin_id(), "admin", true), &request)
                .expect("decided")
        );
    }

    #[test]
    fn deactivating_an_active_admin_is_a_last_admin_risk() {
        let request = UpdateUserRequest {
            is_active: Some(false),
            ..UpdateUserRequest::default()
        };

        assert!(
            would_remove_active_admin(&record(admin_id(), "admin", true), &request)
                .expect("decided")
        );
    }

    #[test]
    fn re_activating_an_inactive_admin_is_not_a_removal() {
        let request = UpdateUserRequest {
            is_active: Some(true),
            ..UpdateUserRequest::default()
        };

        assert!(
            !would_remove_active_admin(&record(admin_id(), "admin", false), &request)
                .expect("decided")
        );
    }

    #[test]
    fn renaming_an_admin_is_not_a_removal() {
        assert!(
            !would_remove_active_admin(&record(admin_id(), "admin", true), &rename())
                .expect("decided")
        );
    }

    #[test]
    fn demoting_a_plain_user_is_not_a_last_admin_risk() {
        let request = UpdateUserRequest {
            role: Some(Role::User),
            ..UpdateUserRequest::default()
        };

        assert!(
            !would_remove_active_admin(&record(user_id(), "user", true), &request)
                .expect("decided")
        );
    }

    #[test]
    fn deleting_an_active_admin_is_guarded_and_deleting_a_user_is_not() {
        assert!(is_active_admin(&record(admin_id(), "admin", true)).expect("decided"));
        assert!(!is_active_admin(&record(admin_id(), "admin", false)).expect("decided"));
        assert!(!is_active_admin(&record(user_id(), "user", true)).expect("decided"));
    }

    #[test]
    fn an_unknown_stored_role_fails_closed() {
        let error = is_active_admin(&record(admin_id(), "owner", true)).expect_err("unknown role");
        assert_eq!(error.status(), StatusCode::INTERNAL_SERVER_ERROR);
    }

    #[test]
    fn an_account_may_delete_itself_but_not_another_account() {
        check_delete_policy(&principal(user_id(), Role::User), user_id()).expect("own account");

        let error = check_delete_policy(&principal(user_id(), Role::User), other_id())
            .expect_err("foreign account");
        assert_eq!(error.status(), StatusCode::FORBIDDEN);
    }
}
