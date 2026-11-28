/**
 * Stripe webhook receiver.
 *
 * WHY a raw-body route handler: signature verification hashes the exact bytes
 * Stripe signed, so `request.text()` (never `request.json()`, which re-serialises)
 * is the payload that must reach the verifier. Any body parsing before that point
 * silently breaks every delivery.
 *
 * WHY the handler never returns 2xx for a signature failure: Stripe retries
 * non-2xx responses, and a forged request should not be retried. A 400 stops it.
 * Unexpected failures are deliberately *not* caught, so the platform answers 500
 * and Stripe retries a delivery that may simply have hit a cold database.
 */

import { NextResponse } from "next/server";

import { env } from "@/lib/env";
import { BillingSignatureError, handleStripeWebhook } from "@/server/billing";

/** The Stripe SDK needs Node APIs for its synchronous signature check. */
export const runtime = "nodejs";

/** Webhooks are per-delivery: caching one would drop the next event. */
export const dynamic = "force-dynamic";

const SIGNATURE_HEADER = "stripe-signature";

export async function POST(request: Request): Promise<NextResponse> {
  // Without the signing secret there is no way to tell Stripe from an attacker,
  // so an unconfigured deployment answers 503 instead of trusting the body.
  if (env.STRIPE_WEBHOOK_SECRET === undefined) {
    return NextResponse.json(
      { error: "Billing webhooks are not configured for this deployment." },
      { status: 503 },
    );
  }

  const signature = request.headers.get(SIGNATURE_HEADER);
  if (signature === null || signature.length === 0) {
    return NextResponse.json({ error: `Missing ${SIGNATURE_HEADER} header.` }, { status: 400 });
  }

  const payload = await request.text();
  if (payload.length === 0) {
    return NextResponse.json({ error: "The webhook body was empty." }, { status: 400 });
  }

  try {
    const outcome = await handleStripeWebhook(payload, signature);
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    if (error instanceof BillingSignatureError) {
      return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
    }
    throw error;
  }
}
