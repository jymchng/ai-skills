//! Shared harness for the integration tests.
//!
//! Two facts shape this module, and both are deliberate:
//!
//! - **The tests run against a real PostgreSQL database.** The schema, its constraints and the
//!   migration runner are part of what the template ships, so a mock would test the mock. When
//!   `DATABASE_URL` is unset the database-backed tests skip with an explicit message instead of
//!   failing: a red suite that only needed a database is a suite people learn to ignore.
//! - **The tests share one database.** Cargo runs test binaries in parallel processes, so a
//!   `TRUNCATE` in one binary would delete rows another one is asserting on. Every test therefore
//!   works on rows it created, named with a fresh UUID, and asserts *its own* rows rather than
//!   global counts. A test that fails leaves its rows behind; `docker compose down -v` is the
//!   reset, and the `tests/schema.rs` helpers delete what they created on the way out.
//!
//! What the harness does *not* do: it never calls [`{{crate_name}}::bootstrap::build_application`],
//! because that installs the global tracing subscriber and a second installation fails. The
//! harness performs the same steps in the same order — pool, migrations, state, router — and
//! installs a test subscriber once per binary instead.

#![allow(dead_code)]

use std::sync::{Arc, Once};
use std::time::{Duration, Instant};

use axum::{
    Router,
    body::Body,
    http::{
        Method, Request, StatusCode,
        header,
        request::Builder,
    },
};
use serde_json::{Value, json};
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;
use uuid::Uuid;

use {{crate_name}}::{
    bootstrap::Dependencies,
    config::{Environment, Secret, Settings},
    database::pool,
    http::router,
    observability::{logging, metrics::Metrics},
    state::AppState,
};

/// Signing key used by every test.
///
/// Long enough for [`Settings::validate`] and constant across tests so a token minted in one
/// helper verifies in another. It is not a secret: it exists only inside a test binary.
const TEST_JWT_SECRET: &str = "integration-test-signing-key-not-a-real-secret";

/// Password every test account is created with.
///
/// Argon2id is run with the *production* parameters here: lowering them for speed would test a
/// hasher the deployment does not use.
pub const PASSWORD: &str = "correct horse battery staple";

/// Address used by the "no database" app. Nothing listens on port 1, so a connection attempt is
/// refused immediately rather than after a timeout.
const UNREACHABLE_DATABASE: &str = "postgres://nobody:nobody@127.0.0.1:1/unconfigured";

static SKIP_NOTICE: Once = Once::new();
static LOGGING: Once = Once::new();

/// The configured database URL, when there is one.
pub fn database_url() -> Option<String> {
    match std::env::var("DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => Some(url),
        _ => None,
    }
}

/// Prints the reason a database-backed test did nothing, once per test binary.
fn announce_skip() {
    SKIP_NOTICE.call_once(|| {
        eprintln!(
            "\n[skipped] DATABASE_URL is not set, so the database-backed tests did nothing.\n\
             These tests use a real PostgreSQL because the schema, its constraints and the \
             migration runner are part of what they check.\n\
             To run them: `docker compose up -d db` then\n\
             \x20   export DATABASE_URL='postgres://app:app@localhost:5432/app?sslmode=disable'\n\
             (the same throwaway URL as .env.example). Tests that need no database still ran.\n"
        );
    });
}

/// Installs a `warn`-level subscriber once per binary.
///
/// `logging::init_for_tests` returns `false` when a subscriber already exists, which is the
/// expected outcome for every call after the first, so the result is deliberately ignored.
fn install_logging() {
    LOGGING.call_once(|| {
        logging::init_for_tests();
    });
}

/// Settings for a test process.
///
/// Built from the `Default` impls rather than from `config/*.toml` so a test does not depend on
/// the working directory, and so an `APP__*` variable in the developer's shell cannot change what
/// a test asserts. The three overrides that matter:
///
/// - the URL comes from `DATABASE_URL`, never from a file;
/// - the rate limit is raised: a test that makes twenty calls must not measure the limiter;
/// - logging is pinned to `warn`, so a passing run is quiet.
pub fn test_settings(url: &str) -> Settings {
    let mut settings = Settings::default();
    settings.environment = Environment::Development;
    settings.database.url = Secret::new(url);
    settings.database.max_connections = 5;
    settings.database.min_connections = 1;
    settings.database.acquire_timeout_ms = 2_000;
    settings.auth.jwt_secret = Secret::new(TEST_JWT_SECRET);
    settings.auth.access_token_ttl_s = 900;
    settings.auth.refresh_token_ttl_s = 2_592_000;
    settings.http.rate_limit_per_minute = 1_000_000;
    settings.observability.log_level = "warn".to_owned();
    settings
        .validate()
        .expect("the test settings must satisfy every validation rule");
    settings
}

/// Connects to the database and applies the migrations, or returns `None` when there is no
/// `DATABASE_URL`.
///
/// The two calls are the same two `Dependencies::build` makes; a schema test needs the pool and
/// nothing else, and going through the state and router would only add noise to a failure.
pub async fn connect() -> Option<PgPool> {
    let Some(url) = database_url() else {
        announce_skip();
        return None;
    };

    install_logging();
    let settings = test_settings(&url);
    let pool = pool::connect(&settings.database)
        .await
        .expect("connect to DATABASE_URL");
    pool::migrate(&pool).await.expect("apply migrations");
    Some(pool)
}

/// A running application: the real router, state and pool, without a bound socket.
pub struct TestApp {
    router: Router,
    settings: Arc<Settings>,
    pool: PgPool,
}

/// Builds the application against `DATABASE_URL`, or returns `None` when it is unset.
///
/// Callers read `let Some(app) = app().await else { return; };` — skipping is a `return`, not a
/// silent pass, and the notice printed by [`announce_skip`] says why nothing ran.
pub async fn app() -> Option<TestApp> {
    let Some(url) = database_url() else {
        announce_skip();
        return None;
    };
    install_logging();

    let settings = Arc::new(test_settings(&url));
    let dependencies = Dependencies::build(&settings)
        .await
        .expect("database dependencies: is PostgreSQL running and DATABASE_URL correct?");

    let pool = dependencies.database.clone();
    let state = AppState::new(Arc::clone(&settings), dependencies);
    let router = router::build(&state);

    Some(TestApp {
        router,
        settings,
        pool,
    })
}

impl TestApp {
    /// Builds an application whose pool can never connect.
    ///
    /// Used by the tests that assert a *negative*: liveness must answer while the database is
    /// unreachable, and readiness must answer `503` rather than hang or panic.
    pub fn without_database() -> Self {
        install_logging();

        let settings = Arc::new(test_settings(UNREACHABLE_DATABASE));
        let pool = PgPoolOptions::new()
            .max_connections(1)
            // Short on purpose: the test asserts a refusal, and waiting three seconds to learn
            // that nothing is listening on port 1 would only make the suite slow.
            .acquire_timeout(Duration::from_millis(500))
            .connect_lazy(UNREACHABLE_DATABASE)
            .expect("a syntactically valid URL for a lazy pool");

        let state = AppState::new(
            Arc::clone(&settings),
            Dependencies {
                database: pool.clone(),
                metrics: Arc::new(Metrics::new()),
                started_at: Instant::now(),
            },
        );

        Self {
            router: router::build(&state),
            settings,
            pool,
        }
    }

    /// The connection pool, for the few assertions that need SQL rather than HTTP.
    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    /// The settings this application was built with.
    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    /// Sends one request through the real router.
    pub async fn send(&self, request: Request<Body>) -> ApiResponse {
        let response = self
            .router
            .clone()
            .oneshot(request)
            .await
            .expect("the router is infallible");
        ApiResponse::from_response(response).await
    }

    /// Starts a request builder for a method and path.
    pub fn request(&self, method: Method, uri: &str) -> Builder {
        Request::builder().method(method).uri(uri)
    }

    async fn send_json(
        &self,
        method: Method,
        uri: &str,
        body: Option<&Value>,
        token: Option<&str>,
    ) -> ApiResponse {
        let mut builder = self.request(method, uri);
        if let Some(token) = token {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }

        let request = match body {
            Some(value) => builder
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(value.to_string())),
            None => builder.body(Body::empty()),
        }
        .expect("a well-formed test request");

        self.send(request).await
    }

    /// `GET`, unauthenticated.
    pub async fn get(&self, uri: &str) -> ApiResponse {
        self.send_json(Method::GET, uri, None, None).await
    }

    /// `GET` with a bearer access token.
    pub async fn get_as(&self, uri: &str, token: &str) -> ApiResponse {
        self.send_json(Method::GET, uri, None, Some(token)).await
    }

    /// `POST` a JSON body, unauthenticated.
    pub async fn post_json(&self, uri: &str, body: Value) -> ApiResponse {
        self.send_json(Method::POST, uri, Some(&body), None).await
    }

    /// `POST` a JSON body with a bearer access token.
    pub async fn post_json_as(&self, uri: &str, token: &str, body: Value) -> ApiResponse {
        self.send_json(Method::POST, uri, Some(&body), Some(token))
            .await
    }

    /// `PATCH` a JSON body with a bearer access token.
    pub async fn patch_json_as(&self, uri: &str, token: &str, body: Value) -> ApiResponse {
        self.send_json(Method::PATCH, uri, Some(&body), Some(token))
            .await
    }

    /// `DELETE` with a bearer access token.
    pub async fn delete_as(&self, uri: &str, token: &str) -> ApiResponse {
        self.send_json(Method::DELETE, uri, None, Some(token)).await
    }

    /// `POST /api/v1/auth/register`.
    pub async fn register(&self, email: &str) -> ApiResponse {
        self.post_json(
            "/api/v1/auth/register",
            json!({
                "email": email,
                "password": PASSWORD,
                "display_name": "Integration Test",
            }),
        )
        .await
    }

    /// `POST /api/v1/auth/login`.
    pub async fn login(&self, email: &str, password: &str) -> ApiResponse {
        self.post_json(
            "/api/v1/auth/login",
            json!({ "email": email, "password": password }),
        )
        .await
    }

    /// Registers an account and logs in, returning the row id and both tokens.
    pub async fn account(&self, tag: &str) -> TestAccount {
        let email = unique_email(tag);

        let created = self.register(&email).await;
        assert_eq!(
            created.status,
            StatusCode::CREATED,
            "registration failed: {}",
            created.text()
        );
        let id = created.json()["id"]
            .as_str()
            .expect("the registration response carries an id")
            .parse::<Uuid>()
            .expect("the id is a UUID");

        self.login_account(id, email).await
    }

    /// Registers an account, promotes it in the database and logs in again.
    ///
    /// Promotion has to happen over SQL: granting `admin` through `PATCH /api/v1/users/{id}`
    /// requires an admin already, so the first one can only come from the schema. The second
    /// login is not optional either — the role travels inside the access token, so the token
    /// issued before the promotion still says `user`.
    pub async fn admin(&self, tag: &str) -> TestAccount {
        let account = self.account(tag).await;

        sqlx::query("UPDATE users SET role = 'admin' WHERE id = $1")
            .bind(account.id)
            .execute(&self.pool)
            .await
            .expect("promote the test account to admin");

        let tokens = self.login(&account.email, &account.password).await;
        assert_eq!(
            tokens.status,
            StatusCode::OK,
            "the second login failed: {}",
            tokens.text()
        );
        let body = tokens.json();

        TestAccount {
            access_token: body["access_token"]
                .as_str()
                .expect("an access token")
                .to_owned(),
            ..account
        }
    }

    /// Logs in with [`PASSWORD`] and returns the account with fresh tokens.
    pub async fn login_account(&self, id: Uuid, email: String) -> TestAccount {
        let tokens = self.login(&email, PASSWORD).await;
        assert_eq!(
            tokens.status,
            StatusCode::OK,
            "login failed: {}",
            tokens.text()
        );
        let body = tokens.json();

        TestAccount {
            id,
            email,
            password: PASSWORD.to_owned(),
            access_token: body["access_token"]
                .as_str()
                .expect("an access token")
                .to_owned(),
            refresh_token: body["refresh_token"]
                .as_str()
                .expect("a refresh token")
                .to_owned(),
        }
    }

    /// Deletes a row directly, cascading to its refresh tokens.
    ///
    /// Used by the tests that only need the data to be gone; the delete endpoint has its own
    /// test, which asserts the `204` and the `404` that follows it.
    pub async fn remove(&self, id: Uuid) {
        let _ = sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await;
    }
}

/// An account created by a test, with the credentials and tokens it was handed.
pub struct TestAccount {
    /// Row id.
    pub id: Uuid,
    /// Email address, unique per test.
    pub email: String,
    /// The password every helper uses.
    pub password: String,
    /// Bearer access token.
    pub access_token: String,
    /// Refresh token, for the rotation tests.
    pub refresh_token: String,
}

impl TestAccount {
    /// The account's own resource path.
    pub fn path(&self) -> String {
        format!("/api/v1/users/{}", self.id)
    }
}

/// An email address that cannot collide with another test's.
pub fn unique_email(tag: &str) -> String {
    format!("{tag}-{}@example.test", Uuid::new_v4())
}

/// A decoded response, so a test can assert on the status, a header and the body separately.
#[derive(Debug)]
pub struct ApiResponse {
    /// Status code.
    pub status: StatusCode,
    /// Response headers.
    pub headers: axum::http::HeaderMap,
    /// Raw body bytes.
    pub body: Vec<u8>,
}

impl ApiResponse {
    async fn from_response(response: axum::response::Response) -> Self {
        let status = response.status();
        let headers = response.headers().clone();
        let body = axum::body::to_bytes(response.into_body(), 4 * 1024 * 1024)
            .await
            .expect("the response body is readable")
            .to_vec();

        Self {
            status,
            headers,
            body,
        }
    }

    /// The body parsed as JSON.
    ///
    /// Panics rather than returning an `Option`: every endpoint in this template answers JSON,
    /// so a body that is not JSON is the failure the caller is looking for, and the panic message
    /// shows the body.
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|error| {
            panic!(
                "expected a JSON body, got {error}: {}",
                String::from_utf8_lossy(&self.body)
            )
        })
    }

    /// The body as text.
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }

    /// One response header, if present and printable.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).and_then(|value| value.to_str().ok())
    }

    /// The problem type URI, or an empty string when the body is not a problem document.
    pub fn problem_type(&self) -> String {
        self.json()["type"].as_str().unwrap_or_default().to_owned()
    }

    /// The `(field, message)` pairs of a validation problem, empty for any other response.
    pub fn field_errors(&self) -> Vec<(String, String)> {
        self.json()["errors"]
            .as_array()
            .map(|errors| {
                errors
                    .iter()
                    .map(|error| {
                        (
                            error["field"].as_str().unwrap_or_default().to_owned(),
                            error["message"].as_str().unwrap_or_default().to_owned(),
                        )
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Whether a validation problem names this field.
    pub fn mentions_field(&self, field: &str) -> bool {
        self.field_errors()
            .iter()
            .any(|(name, _)| name == field)
    }
}
