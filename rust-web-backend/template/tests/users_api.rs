//! End-to-end HTTP tests for `/api/v1/users`, and for the authentication they depend on.
//!
//! Every test here talks to the real router with a real pool: extractor order, middleware,
//! validation, authorization, SQL and the problem-document shape are all in scope. Nothing is
//! mocked, because the interface under test is HTTP and the contract is the status code plus the
//! body.
//!
//! Tests skip when `DATABASE_URL` is unset (see [`common`]); they share one database, so each
//! works on accounts it created and never asserts a global count.

mod common;

use axum::http::StatusCode;
use serde_json::json;

use {{crate_name}}::errors::problem_type;

const USERS: &str = "/api/v1/users";

#[tokio::test]
async fn a_request_without_a_token_is_401() {
    let app = common::TestApp::without_database();

    let response = app.get(USERS).await;

    assert_eq!(response.status, StatusCode::UNAUTHORIZED);
    assert_eq!(response.problem_type(), problem_type("unauthenticated"));
    assert_eq!(
        response.header("www-authenticate"),
        Some("Bearer realm=\"api\""),
        "RFC 6750 asks for the challenge; a client needs to know the scheme"
    );
    assert!(
        response.text().to_lowercase().contains("authorization"),
        "the detail should say what is missing: {}",
        response.text()
    );
}

#[tokio::test]
async fn a_token_that_is_not_a_jwt_is_401() {
    let app = common::TestApp::without_database();

    let response = app.get_as(USERS, "this-is-not-a-token").await;

    assert_eq!(response.status, StatusCode::UNAUTHORIZED);
    assert_eq!(response.problem_type(), problem_type("unauthenticated"));
    // The verification failure is not restated: naming the exact reason helps an attacker more
    // than it helps a client.
    assert!(
        !response.text().contains("signature"),
        "the response must not describe why verification failed: {}",
        response.text()
    );
}

#[tokio::test]
async fn a_refresh_token_is_not_accepted_as_an_access_token() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("refresh-as-access").await;

    let response = app.get_as(USERS, &account.refresh_token).await;

    assert_eq!(
        response.status,
        StatusCode::UNAUTHORIZED,
        "the `typ` claim is what keeps a 30-day token out of the access path"
    );
    assert_eq!(response.problem_type(), problem_type("unauthenticated"));

    app.remove(account.id).await;
}

#[tokio::test]
async fn a_plain_user_cannot_list_accounts() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("list-forbidden").await;

    let response = app.get_as(USERS, &account.access_token).await;

    assert_eq!(response.status, StatusCode::FORBIDDEN);
    assert_eq!(response.problem_type(), problem_type("forbidden"));

    app.remove(account.id).await;
}

#[tokio::test]
async fn a_plain_user_cannot_create_an_account() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("create-forbidden").await;

    let response = app
        .post_json_as(
            USERS,
            &account.access_token,
            json!({
                "email": common::unique_email("smuggled"),
                "password": common::PASSWORD,
                "display_name": "Smuggled",
            }),
        )
        .await;

    assert_eq!(response.status, StatusCode::FORBIDDEN);
    assert_eq!(response.problem_type(), problem_type("forbidden"));

    app.remove(account.id).await;
}

#[tokio::test]
async fn an_admin_can_list_a_page_of_accounts() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("list-admin").await;

    let response = app.get_as(&format!("{USERS}?limit=5&offset=0"), &admin.access_token).await;

    assert_eq!(
        response.status,
        StatusCode::OK,
        "listing failed: {}",
        response.text()
    );
    let body = response.json();
    assert_eq!(body["page"]["limit"], 5);
    assert_eq!(body["page"]["offset"], 0);
    assert!(body["page"]["total"].as_u64().unwrap_or_default() >= 1);

    let items = body["items"].as_array().expect("a page of items");
    assert!(items.len() <= 5, "the page must honour the limit");
    assert!(
        items.iter().all(|item| item.get("id").is_some()
            && item.get("email").is_some()
            && item.get("created_at").is_some()),
        "every row is projected through the response DTO"
    );
    assert!(
        items
            .iter()
            .all(|item| !item.to_string().contains("argon2") && !item.to_string().contains("password")),
        "a listing must never carry a credential"
    );

    // `has_more` is derived from the page, not guessed by the client from the array length.
    let total = body["page"]["total"].as_u64().unwrap_or_default();
    let has_more = body["page"]["has_more"].as_bool().expect("has_more is a boolean");
    assert_eq!(has_more, (items.len() as u64) < total);

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_page_size_above_the_ceiling_is_rejected_rather_than_clamped() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("page-ceiling").await;

    let response = app
        .get_as(&format!("{USERS}?limit=101"), &admin.access_token)
        .await;

    assert_eq!(response.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(response.problem_type(), problem_type("validation"));
    assert!(
        response.mentions_field("limit"),
        "the failing field must be named: {}",
        response.text()
    );
    assert!(
        response.text().contains("limit must be at most 100"),
        "the client needs to know the ceiling: {}",
        response.text()
    );

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_zero_page_size_is_rejected() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("page-zero").await;

    let response = app.get_as(&format!("{USERS}?limit=0"), &admin.access_token).await;

    assert_eq!(response.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(response.mentions_field("limit"), "{}", response.text());

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_non_numeric_page_size_is_rejected() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("page-garbage").await;

    let response = app
        .get_as(&format!("{USERS}?limit=lots"), &admin.access_token)
        .await;

    assert_eq!(
        response.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "an unparseable parameter is a client error, not a default"
    );
    assert_eq!(response.problem_type(), problem_type("validation"));

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_plain_user_can_read_their_own_record() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("read-own").await;

    let response = app.get_as(&account.path(), &account.access_token).await;

    assert_eq!(response.status, StatusCode::OK);
    let body = response.json();
    assert_eq!(body["email"], account.email.as_str());
    assert_eq!(body["role"], "user");
    assert_eq!(body["is_active"], true);

    app.remove(account.id).await;
}

#[tokio::test]
async fn a_plain_user_cannot_read_another_account() {
    let Some(app) = common::app().await else {
        return;
    };
    let caller = app.account("read-other-caller").await;
    let victim = app.account("read-other-victim").await;

    let response = app.get_as(&victim.path(), &caller.access_token).await;

    // 403 rather than 404: the caller may not touch it, but the resource is real, and pretending
    // otherwise costs a debugging session.
    assert_eq!(response.status, StatusCode::FORBIDDEN);
    assert_eq!(response.problem_type(), problem_type("forbidden"));

    app.remove(caller.id).await;
    app.remove(victim.id).await;
}

#[tokio::test]
async fn an_admin_can_read_any_account() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("read-any-admin").await;
    let account = app.account("read-any-user").await;

    let response = app.get_as(&account.path(), &admin.access_token).await;

    assert_eq!(response.status, StatusCode::OK);
    assert_eq!(response.json()["email"], account.email.as_str());

    app.remove(admin.id).await;
    app.remove(account.id).await;
}

#[tokio::test]
async fn an_admin_can_create_an_account_and_it_can_log_in() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("create-admin").await;
    let email = common::unique_email("created");

    let created = app
        .post_json_as(
            USERS,
            &admin.access_token,
            json!({
                "email": email,
                "password": common::PASSWORD,
                "display_name": "Created Person",
                "role": "user",
            }),
        )
        .await;

    assert_eq!(created.status, StatusCode::CREATED, "{}", created.text());
    let body = created.json();
    let id = body["id"].as_str().expect("an id").to_owned();
    assert_eq!(body["email"], email.as_str());
    assert_eq!(body["display_name"], "Created Person");
    assert_eq!(body["role"], "user");
    let expected_location = format!("/api/v1/users/{id}");
    assert_eq!(
        created.header("location"),
        Some(expected_location.as_str()),
        "201 must say where the resource is"
    );

    // The stored hash is a working Argon2id digest: the new account can authenticate.
    let login = app.login(&email, common::PASSWORD).await;
    assert_eq!(login.status, StatusCode::OK, "{}", login.text());
    assert_eq!(login.json()["token_type"], "Bearer");

    let uuid = id.parse().expect("a UUID");
    app.remove(admin.id).await;
    app.remove(uuid).await;
}

#[tokio::test]
async fn a_duplicate_email_is_409() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("duplicate-admin").await;
    let email = common::unique_email("duplicate");

    let first = app
        .post_json_as(
            USERS,
            &admin.access_token,
            json!({ "email": email, "password": common::PASSWORD, "display_name": "First" }),
        )
        .await;
    assert_eq!(first.status, StatusCode::CREATED, "{}", first.text());

    let second = app
        .post_json_as(
            USERS,
            &admin.access_token,
            json!({ "email": email, "password": common::PASSWORD, "display_name": "Second" }),
        )
        .await;

    assert_eq!(second.status, StatusCode::CONFLICT);
    assert_eq!(second.problem_type(), problem_type("conflict"));
    assert!(
        !second.text().contains("users_email_unique"),
        "the constraint name is an implementation detail, not an API contract: {}",
        second.text()
    );

    let id = first.json()["id"].as_str().expect("an id").to_owned();
    app.remove(admin.id).await;
    app.remove(id.parse().expect("a UUID")).await;
}

#[tokio::test]
async fn a_creation_with_an_invalid_body_is_422() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("validation-admin").await;

    let response = app
        .post_json_as(
            USERS,
            &admin.access_token,
            json!({
                "email": "not-an-email",
                "password": "short",
                "display_name": "   ",
            }),
        )
        .await;

    assert_eq!(response.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(response.problem_type(), problem_type("validation"));
    assert_eq!(
        response.header("content-type"),
        Some("application/problem+json")
    );
    for field in ["email", "password", "display_name"] {
        assert!(
            response.mentions_field(field),
            "`{field}` is missing from {}",
            response.text()
        );
    }

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_plain_user_cannot_grant_themselves_admin() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("self-promotion").await;

    let response = app
        .patch_json_as(&account.path(), &account.access_token, json!({ "role": "admin" }))
        .await;

    assert_eq!(
        response.status,
        StatusCode::FORBIDDEN,
        "the single most valuable bug in an RBAC system"
    );
    assert_eq!(response.problem_type(), problem_type("forbidden"));

    // The stored role is unchanged, which is the property that actually matters.
    let stored: String = sqlx::query_scalar("SELECT role FROM users WHERE id = $1")
        .bind(account.id)
        .fetch_one(app.pool())
        .await
        .expect("read the stored role");
    assert_eq!(stored, "user");

    app.remove(account.id).await;
}

#[tokio::test]
async fn a_plain_user_can_change_their_own_display_name() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("rename-self").await;

    let response = app
        .patch_json_as(
            &account.path(),
            &account.access_token,
            json!({ "display_name": "  Renamed Person  " }),
        )
        .await;

    assert_eq!(response.status, StatusCode::OK, "{}", response.text());
    assert_eq!(
        response.json()["display_name"], "Renamed Person",
        "the service trims the value it stores"
    );

    app.remove(account.id).await;
}

#[tokio::test]
async fn an_empty_patch_is_422() {
    let Some(app) = common::app().await else {
        return;
    };
    let account = app.account("empty-patch").await;

    let response = app
        .patch_json_as(&account.path(), &account.access_token, json!({}))
        .await;

    assert_eq!(
        response.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "a patch that changes nothing must not answer 200: the client cannot tell it from a typo"
    );
    assert!(response.mentions_field("body"), "{}", response.text());

    app.remove(account.id).await;
}

#[tokio::test]
async fn an_admin_cannot_set_another_accounts_password() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("password-admin").await;
    let account = app.account("password-target").await;

    let response = app
        .patch_json_as(
            &account.path(),
            &admin.access_token,
            json!({ "password": "an-admin-chosen-password" }),
        )
        .await;

    assert_eq!(
        response.status,
        StatusCode::FORBIDDEN,
        "an admin who can set a password can log in as that account"
    );
    assert_eq!(response.problem_type(), problem_type("forbidden"));

    app.remove(admin.id).await;
    app.remove(account.id).await;
}

#[tokio::test]
async fn deleting_your_own_account_answers_204_and_then_404() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("delete-admin").await;
    let account = app.account("delete-self").await;

    let deleted = app
        .delete_as(&account.path(), &account.access_token)
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
    assert!(
        deleted.body.is_empty(),
        "204 must not carry a body: {}",
        deleted.text()
    );

    let gone = app.get_as(&account.path(), &admin.access_token).await;
    assert_eq!(gone.status, StatusCode::NOT_FOUND);
    assert_eq!(gone.problem_type(), problem_type("not-found"));

    app.remove(admin.id).await;
}

#[tokio::test]
async fn a_disabled_account_cannot_log_in() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("disabled-admin").await;
    let email = common::unique_email("disabled");

    let created = app
        .post_json_as(
            USERS,
            &admin.access_token,
            json!({
                "email": email,
                "password": common::PASSWORD,
                "display_name": "Disabled Person",
                "is_active": false,
            }),
        )
        .await;
    assert_eq!(created.status, StatusCode::CREATED, "{}", created.text());
    assert_eq!(
        created.json()["is_active"], false,
        "the flag is visible to the account itself, which is how it learns why it cannot log in"
    );

    // The password is correct, so this is 403 rather than 401: disabled is not "wrong password".
    let login = app.login(&email, common::PASSWORD).await;
    assert_eq!(login.status, StatusCode::FORBIDDEN);
    assert_eq!(login.problem_type(), problem_type("forbidden"));

    let id = created.json()["id"].as_str().expect("an id").to_owned();
    app.remove(admin.id).await;
    app.remove(id.parse().expect("a UUID")).await;
}

#[tokio::test]
async fn registration_lowercases_the_email_it_stores() {
    let Some(app) = common::app().await else {
        return;
    };
    let admin = app.admin("case-admin").await;
    let local = format!("MiXeD-{}", uuid::Uuid::new_v4());
    let stored = format!("{}@example.test", local.to_ascii_lowercase());

    let created = app
        .register(&format!("{local}@Example.Test"))
        .await;
    assert_eq!(created.status, StatusCode::CREATED, "{}", created.text());
    assert_eq!(created.json()["email"], stored.as_str());

    let id: uuid::Uuid = created.json()["id"]
        .as_str()
        .expect("an id")
        .parse()
        .expect("a UUID");

    // And the account that receives a token can read itself back under the stored spelling.
    let account = app.login_account(id, stored.clone()).await;
    let fetched = app.get_as(&account.path(), &account.access_token).await;
    assert_eq!(fetched.status, StatusCode::OK);
    assert_eq!(fetched.json()["email"], stored.as_str());

    app.remove(admin.id).await;
    app.remove(id).await;
}
