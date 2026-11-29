import type { captureRequestError } from "@sentry/nextjs";

/**
 * Next calls `register()` once per server runtime. Sentry's server and edge
 * configs are imported lazily so a build without a DSN never pulls the Node
 * SDK into the edge bundle.
 */
export async function register(): Promise<void> {
  if (!process.env.SENTRY_DSN) return;

  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

/** Reports request errors to Sentry when, and only when, a DSN is configured. */
export const onRequestError: typeof captureRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
