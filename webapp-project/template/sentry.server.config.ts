import * as Sentry from "@sentry/nextjs";

/**
 * Sentry is optional by construction: with no DSN the SDK is never initialised,
 * so local development stays quiet and a fork without an account still boots.
 * Traces are sampled at 10% because a SaaS app's request volume makes 100%
 * both expensive and unreadable.
 */
const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? "development",
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    // Never send request bodies or cookies: they carry session tokens and PII.
    beforeSend(event) {
      if (event.request?.cookies) delete event.request.cookies;
      if (event.request?.data) delete event.request.data;
      return event;
    },
  });
}
