//! Process-local metrics in the Prometheus text exposition format.
//!
//! Deliberately tiny: four counters and a duration accumulator cover the questions a backend
//! on-call actually asks ("is it up", "what is it serving", "what is failing", "how slow").
//! A full metrics crate earns its place once labels, histograms and a scrape registry are
//! needed; until then this is auditable in one file and has no dependencies.
//!
//! The counters are per process. With several replicas, the metrics endpoint on each instance
//! is scraped separately, which is what Prometheus expects — no aggregation happens here.

use std::{
    sync::atomic::{AtomicI64, AtomicU64, Ordering},
    time::Duration,
};

use axum::http::StatusCode;

/// Counters for one process.
///
/// Every field is an atomic, so recording a request never takes a lock and never becomes a
/// contention point under load.
#[derive(Debug, Default)]
pub struct Metrics {
    requests_total: AtomicU64,
    requests_in_flight: AtomicI64,
    responses_success: AtomicU64,
    responses_redirect: AtomicU64,
    responses_client_error: AtomicU64,
    responses_server_error: AtomicU64,
    response_duration_micros_total: AtomicU64,
    response_duration_samples: AtomicU64,
}

impl Metrics {
    /// Creates a zeroed registry.
    pub fn new() -> Self {
        Self::default()
    }

    /// Marks a request as started and returns a guard that marks it finished on drop.
    ///
    /// The guard makes the in-flight gauge correct even when a handler panics: the middleware
    /// stack catches the panic, the guard drops, the gauge returns to zero.
    pub fn request_started(&self) -> InFlightGuard<'_> {
        self.requests_total.fetch_add(1, Ordering::Relaxed);
        self.requests_in_flight.fetch_add(1, Ordering::Relaxed);
        InFlightGuard { metrics: self }
    }

    /// Records the status class and duration of a completed request.
    pub fn record_response(&self, status: StatusCode, elapsed: Duration) {
        match status.as_u16() {
            200..=299 => &self.responses_success,
            300..=399 => &self.responses_redirect,
            400..=499 => &self.responses_client_error,
            _ => &self.responses_server_error,
        }
        .fetch_add(1, Ordering::Relaxed);

        // Microseconds keep the counter integral; the exposition converts to seconds.
        self.response_duration_micros_total.fetch_add(
            u64::try_from(elapsed.as_micros()).unwrap_or(u64::MAX),
            Ordering::Relaxed,
        );
        self.response_duration_samples
            .fetch_add(1, Ordering::Relaxed);
    }

    /// Number of requests currently being served.
    pub fn in_flight(&self) -> i64 {
        self.requests_in_flight.load(Ordering::Relaxed)
    }

    /// Renders every metric in the Prometheus text exposition format.
    pub fn render(&self) -> String {
        let samples = self.response_duration_samples.load(Ordering::Relaxed);
        let micros = self.response_duration_micros_total.load(Ordering::Relaxed);
        let seconds = micros as f64 / 1_000_000.0;

        format!(
            "\
# HELP http_requests_total Total HTTP requests received.
# TYPE http_requests_total counter
http_requests_total {}
# HELP http_requests_in_flight HTTP requests currently being served.
# TYPE http_requests_in_flight gauge
http_requests_in_flight {}
# HELP http_responses_total HTTP responses by status class.
# TYPE http_responses_total counter
http_responses_total{{class=\"2xx\"}} {}
http_responses_total{{class=\"3xx\"}} {}
http_responses_total{{class=\"4xx\"}} {}
http_responses_total{{class=\"5xx\"}} {}
# HELP http_response_duration_seconds_sum Total time spent serving requests.
# TYPE http_response_duration_seconds_sum counter
http_response_duration_seconds_sum {seconds:.6}
# HELP http_response_duration_seconds_count Number of timed requests.
# TYPE http_response_duration_seconds_count counter
http_response_duration_seconds_count {samples}
",
            self.requests_total.load(Ordering::Relaxed),
            self.requests_in_flight.load(Ordering::Relaxed),
            self.responses_success.load(Ordering::Relaxed),
            self.responses_redirect.load(Ordering::Relaxed),
            self.responses_client_error.load(Ordering::Relaxed),
            self.responses_server_error.load(Ordering::Relaxed),
        )
    }
}

/// Keeps the in-flight gauge balanced.
#[derive(Debug)]
pub struct InFlightGuard<'a> {
    metrics: &'a Metrics,
}

impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        self.metrics
            .requests_in_flight
            .fetch_sub(1, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_in_flight_gauge_returns_to_zero() {
        let metrics = Metrics::new();
        {
            let _guard = metrics.request_started();
            assert_eq!(metrics.in_flight(), 1);
        }
        assert_eq!(metrics.in_flight(), 0);
    }

    #[test]
    fn responses_are_counted_by_class() {
        let metrics = Metrics::new();
        metrics.record_response(StatusCode::OK, Duration::from_millis(10));
        metrics.record_response(StatusCode::NOT_FOUND, Duration::from_millis(2));
        metrics.record_response(StatusCode::INTERNAL_SERVER_ERROR, Duration::from_millis(1));

        let rendered = metrics.render();
        assert!(rendered.contains("http_responses_total{class=\"2xx\"} 1"));
        assert!(rendered.contains("http_responses_total{class=\"4xx\"} 1"));
        assert!(rendered.contains("http_responses_total{class=\"5xx\"} 1"));
        assert!(rendered.contains("http_response_duration_seconds_count 3"));
    }

    #[test]
    fn the_exposition_is_well_formed() {
        let metrics = Metrics::new();
        metrics.record_response(StatusCode::OK, Duration::from_micros(1_500));
        let rendered = metrics.render();
        assert!(rendered.starts_with("# HELP http_requests_total"));
        for line in rendered
            .lines()
            .filter(|line| !line.starts_with('#') && !line.is_empty())
        {
            // Every sample line is `name[{labels}] value`.
            assert!(
                line.rsplit_once(' ')
                    .map(|(_, value)| value.trim())
                    .is_some(),
                "malformed sample line: {line}"
            );
        }
        assert!(rendered.contains("http_response_duration_seconds_sum 0.001500"));
    }
}
