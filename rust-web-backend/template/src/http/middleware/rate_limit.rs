//! Per-client rate limiting with a token bucket.
//!
//! The limiter is per process, not distributed. That is a deliberate, stated limitation: with
//! `N` replicas a client can use `N` times the configured rate. Fixing that needs shared state
//! (redis, or a gateway), which is a deployment decision, not a framework one. What this layer
//! does buy is protection against one client monopolising one instance.
//!
//! Buckets refill continuously at `per_minute / 60` tokens per second and are capped at
//! `per_minute`, so a client that has been quiet for a minute gets its full allowance back
//! without a window boundary to straddle.
//!
//! The table of clients is bounded. When it is full, buckets that have refilled completely are
//! dropped first — forgetting a client that is indistinguishable from a new one costs nothing.
//! If every tracked client is still active the table is reset, which admits everyone once; that
//! is the failure mode that keeps memory bounded, and it is logged.

use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex, PoisonError},
    time::Instant,
};

use axum::{
    extract::{ConnectInfo, Request},
    middleware::Next,
    response::Response,
};

use crate::errors::ApplicationError;

/// Ceiling on tracked clients, so a spoofed source-address flood cannot exhaust memory.
const MAX_TRACKED_CLIENTS: usize = 10_000;

/// One client's remaining allowance.
#[derive(Debug)]
struct Bucket {
    tokens: f64,
    last_refill: Instant,
}

/// Per-process token buckets keyed by client address.
#[derive(Debug)]
pub struct RateLimiter {
    per_minute: u32,
    buckets: Mutex<HashMap<IpAddr, Bucket>>,
}

impl RateLimiter {
    /// Creates a limiter allowing `per_minute` requests per client address.
    ///
    /// A zero value would deny every request, which configuration validation rejects; the
    /// `.max(1)` here keeps the arithmetic well-defined if the limiter is ever built by hand.
    pub fn new(per_minute: u32) -> Self {
        Self {
            per_minute: per_minute.max(1),
            buckets: Mutex::new(HashMap::new()),
        }
    }

    /// Number of clients currently tracked, for tests and for a future gauge.
    pub fn tracked_clients(&self) -> usize {
        self.buckets
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .len()
    }

    /// Charges one request to `client`.
    ///
    /// Returns the number of seconds to wait when the allowance is exhausted.
    pub fn check(&self, client: IpAddr) -> Result<(), u64> {
        self.check_at(client, Instant::now())
    }

    /// [`RateLimiter::check`] with an injected clock, so the refill can be tested without
    /// sleeping.
    pub fn check_at(&self, client: IpAddr, now: Instant) -> Result<(), u64> {
        let capacity = f64::from(self.per_minute);
        let refill_per_second = capacity / 60.0;

        let mut buckets = self.buckets.lock().unwrap_or_else(PoisonError::into_inner);

        if buckets.len() >= MAX_TRACKED_CLIENTS && !buckets.contains_key(&client) {
            buckets.retain(|_, bucket| bucket.tokens < capacity);
            if buckets.len() >= MAX_TRACKED_CLIENTS {
                buckets.clear();
                tracing::warn!(
                    clients = MAX_TRACKED_CLIENTS,
                    "rate limiter table was full of active clients and has been reset"
                );
            }
        }

        let bucket = buckets.entry(client).or_insert(Bucket {
            tokens: capacity,
            last_refill: now,
        });

        let elapsed = now
            .saturating_duration_since(bucket.last_refill)
            .as_secs_f64();
        bucket.tokens = (bucket.tokens + elapsed * refill_per_second).min(capacity);
        bucket.last_refill = now;

        if bucket.tokens >= 1.0 {
            bucket.tokens -= 1.0;
            return Ok(());
        }

        // `as` on `f64` saturates, so a degenerate value cannot become a nonsense `Retry-After`.
        let seconds = ((1.0 - bucket.tokens) / refill_per_second).ceil();
        Err(if seconds.is_finite() && seconds >= 1.0 {
            seconds as u64
        } else {
            1
        })
    }
}

/// Charges each request to its peer address, answering `429` when the allowance is exhausted.
pub async fn enforce(limiter: Arc<RateLimiter>, request: Request, next: Next) -> Response {
    let client = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|connect_info| connect_info.0.ip());

    let Some(client) = client else {
        // No peer address means the service was not built with `into_make_service_with_connect_info`,
        // which is the normal case for in-process tests. Limiting those into one shared bucket
        // would make one test throttle another, so the limiter abstains and says so.
        tracing::debug!("request has no peer address; rate limiting is not applied");
        return next.run(request).await;
    };

    match limiter.check(client) {
        Ok(()) => next.run(request).await,
        Err(retry_after_s) => {
            tracing::debug!(%client, retry_after_s, "rate limit exceeded");
            ApplicationError::RateLimited { retry_after_s }.into_response()
        },
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;
    use axum::{Router, body::Body, http::StatusCode, middleware, routing::get};
    use tower::ServiceExt;

    fn client() -> IpAddr {
        IpAddr::from([203, 0, 113, 7])
    }

    #[test]
    fn the_allowance_is_spent_one_request_at_a_time() {
        let limiter = RateLimiter::new(3);
        let now = Instant::now();

        for _ in 0..3 {
            assert!(limiter.check_at(client(), now).is_ok());
        }

        let retry_after = limiter.check_at(client(), now).expect_err("exhausted");
        assert!(retry_after >= 1);
    }

    #[test]
    fn the_bucket_refills_over_time() {
        let limiter = RateLimiter::new(60);
        let start = Instant::now();

        for _ in 0..60 {
            assert!(limiter.check_at(client(), start).is_ok());
        }
        assert!(limiter.check_at(client(), start).is_err());

        // One token per second at 60/minute.
        assert!(
            limiter
                .check_at(client(), start + Duration::from_secs(1))
                .is_ok()
        );
    }

    #[test]
    fn each_client_has_its_own_allowance() {
        let limiter = RateLimiter::new(1);
        let now = Instant::now();
        let other = IpAddr::from([198, 51, 100, 9]);

        assert!(limiter.check_at(client(), now).is_ok());
        assert!(limiter.check_at(client(), now).is_err());
        assert!(limiter.check_at(other, now).is_ok());
        assert_eq!(limiter.tracked_clients(), 2);
    }

    async fn handler() -> &'static str {
        "ok"
    }

    fn app(limiter: Arc<RateLimiter>) -> Router {
        Router::new()
            .route("/", get(handler))
            .layer(middleware::from_fn(move |request, next| {
                let limiter = Arc::clone(&limiter);
                async move { super::enforce(limiter, request, next).await }
            }))
    }

    fn request_from(address: SocketAddr) -> axum::http::Request<Body> {
        let mut request = axum::http::Request::builder()
            .body(Body::empty())
            .expect("request");
        request.extensions_mut().insert(ConnectInfo(address));
        request
    }

    #[tokio::test]
    async fn a_client_over_the_allowance_is_429_with_a_retry_hint() {
        let router = app(Arc::new(RateLimiter::new(1)));
        let address = SocketAddr::from(([203, 0, 113, 7], 40_000));

        assert_eq!(
            router
                .clone()
                .oneshot(request_from(address))
                .await
                .expect("response")
                .status(),
            StatusCode::OK
        );

        let response = router
            .oneshot(request_from(address))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert!(
            response
                .headers()
                .contains_key(axum::http::header::RETRY_AFTER)
        );
    }

    #[tokio::test]
    async fn a_request_without_a_peer_address_is_admitted() {
        let router = app(Arc::new(RateLimiter::new(1)));

        for _ in 0..3 {
            let response = router
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(response.status(), StatusCode::OK);
        }
    }
}
