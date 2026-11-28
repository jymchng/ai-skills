//! JSON body extraction with validation, as one step.
//!
//! Two things a handler must never have to remember:
//!
//! - **Parse, then validate.** Deserialising proves the shape; it says nothing about the
//!   content. Splitting the two across a handler invites the second half being forgotten on one
//!   route.
//! - **Reject with a problem document.** Axum's own rejections carry a plain-text body and a
//!   `text/plain` content type, which makes the one class of error a client can actually fix the
//!   one they cannot parse. Both rejection paths are translated here.
//!
//! The extractor is deliberately a newtype over the payload rather than a marker on the type: the
//! `#[derive(Validate)]` impl stays on the DTO, and a handler that forgets to validate has to
//! write `Json<T>` explicitly, which is visible in review.

use axum::{
    Json,
    extract::{FromRequest, Request, rejection::JsonRejection},
    http::StatusCode,
};
use serde::de::DeserializeOwned;
use validator::Validate;

use crate::errors::{ApplicationError, FieldError};

/// A request body that is both well-formed JSON and valid according to its own rules.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct ValidatedJson<T>(pub T);

impl<T, S> FromRequest<S> for ValidatedJson<T>
where
    T: DeserializeOwned + Validate,
    S: Send + Sync,
{
    type Rejection = ApplicationError;

    async fn from_request(request: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(value) = Json::<T>::from_request(request, state)
            .await
            .map_err(map_json_rejection)?;

        value.validate().map_err(map_validation_errors)?;

        Ok(Self(value))
    }
}

/// Translates axum's byte-level rejection into the API's own vocabulary.
fn map_json_rejection(rejection: JsonRejection) -> ApplicationError {
    match rejection.status() {
        StatusCode::UNSUPPORTED_MEDIA_TYPE => ApplicationError::UnsupportedMediaType {
            expected: "application/json",
        },
        StatusCode::PAYLOAD_TOO_LARGE => ApplicationError::PayloadTooLarge { max_bytes: None },
        // A syntax error or a missing field. The message is fixed rather than derived from the
        // rejection: serde's text quotes the input, and the input may be a secret.
        _ => ApplicationError::validation(vec![FieldError::new(
            "body",
            "malformed_body",
            "the request body is not valid JSON for this endpoint",
        )]),
    }
}

/// Flattens `validator`'s nested result into one entry per failing field.
fn map_validation_errors(errors: validator::ValidationErrors) -> ApplicationError {
    let mut fields = Vec::new();

    for (field, failures) in errors.field_errors() {
        for failure in failures.iter() {
            let code = failure.code.to_string();
            let message = failure
                .message
                .as_ref()
                .map(|message| message.to_string())
                .unwrap_or_else(|| code.clone());
            fields.push(FieldError {
                field: (*field).to_owned(),
                code,
                message,
            });
        }
    }

    if fields.is_empty() {
        // `ValidationErrors` can hold an error that belongs to no field (a struct-level rule).
        fields.push(FieldError::new(
            "body",
            "invalid",
            "the request body failed validation",
        ));
    }

    ApplicationError::validation(fields)
}

#[cfg(test)]
mod tests {
    use axum::{Router, body::Body, http::StatusCode, routing::post};
    use serde::Deserialize;
    use tower::ServiceExt;

    use super::*;

    #[derive(Debug, Deserialize, Validate)]
    struct CreateThing {
        #[validate(length(min = 2, max = 5, message = "must be 2 to 5 characters"))]
        name: String,
    }

    async fn create(ValidatedJson(payload): ValidatedJson<CreateThing>) -> String {
        payload.name
    }

    fn app() -> Router {
        Router::new().route("/", post(create))
    }

    async fn post_json(body: &str, content_type: Option<&str>) -> axum::response::Response {
        let mut builder = axum::http::Request::builder().method("POST");
        if let Some(content_type) = content_type {
            builder = builder.header("content-type", content_type);
        }
        app()
            .oneshot(builder.body(Body::from(body.to_owned())).expect("request"))
            .await
            .expect("response")
    }

    async fn problem(response: axum::response::Response) -> serde_json::Value {
        let bytes = axum::body::to_bytes(response.into_body(), 16_384)
            .await
            .expect("body");
        serde_json::from_slice(&bytes).expect("json")
    }

    #[tokio::test]
    async fn a_valid_body_reaches_the_handler() {
        let response = post_json(r#"{"name":"abc"}"#, Some("application/json")).await;
        assert_eq!(response.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn a_failing_rule_is_422_with_the_field_named() {
        let response = post_json(r#"{"name":"a"}"#, Some("application/json")).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);

        let problem = problem(response).await;
        assert_eq!(problem["type"], "urn:problem-type:validation");
        assert_eq!(problem["errors"][0]["field"], "name");
        assert_eq!(problem["errors"][0]["message"], "must be 2 to 5 characters");
    }

    #[tokio::test]
    async fn malformed_json_is_422_without_quoting_the_body() {
        let response = post_json("{", Some("application/json")).await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            problem(response).await["errors"][0]["code"],
            "malformed_body"
        );
    }

    #[tokio::test]
    async fn a_missing_content_type_is_415() {
        let response = post_json(r#"{"name":"abc"}"#, None).await;
        assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(
            problem(response).await["type"],
            "urn:problem-type:unsupported-media-type"
        );
    }
}
