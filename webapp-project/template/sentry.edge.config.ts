import * as Sentry from "@sentry/nextjs";

/**
 * The edge runtime has no Node APIs, so this configuration stays minimal and
 * follows the same opt-in rule: no DSN, no initialisation.
 */
const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? "development",
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
  });
}
