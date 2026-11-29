"use server";

import "server-only";

import { redirect } from "next/navigation";

import { openBillingPortal, startCheckout } from "@/server/billing";
import type { ActionResult } from "@/types";

/**
 * Billing Server Actions.
 *
 * WHY these live in their own module instead of inline `action={async () => ...}`
 * closures in the page: a closure is re-created on every render, cannot be unit
 * tested, and — as the first version of this page did — can silently drop the
 * checkout URL it just created. As exported actions they are ordinary functions
 * the form can also surface errors from.
 *
 * WHY `formData` rather than typed arguments: a form action is a public POST
 * endpoint, so every field is untrusted input and is validated here.
 */

export type BillingFormState = ActionResult<{ url: string }> | null;

const INVALID_FORM = "That request was not valid. Reload the page and try again.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return "Billing could not be started. Please try again.";
}

function readSlug(formData: FormData): string | null {
  const value = formData.get("orgSlug");
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Starts a Stripe Checkout session and redirects to the hosted page. */
export async function startCheckoutAction(
  _previous: BillingFormState,
  formData: FormData,
): Promise<BillingFormState> {
  const orgSlug = readSlug(formData);
  const planId = formData.get("planId");

  if (orgSlug === null || typeof planId !== "string") {
    return { ok: false, error: INVALID_FORM };
  }

  let url: string;
  try {
    ({ url } = await startCheckout({ orgSlug, planId }));
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }

  // Outside the try/catch: `redirect` signals success by throwing NEXT_REDIRECT,
  // and catching it here would turn a redirect into an error message.
  redirect(url);
}

/** Opens the Stripe customer portal and redirects to it. */
export async function openBillingPortalAction(
  _previous: BillingFormState,
  formData: FormData,
): Promise<BillingFormState> {
  const orgSlug = readSlug(formData);

  if (orgSlug === null) {
    return { ok: false, error: INVALID_FORM };
  }

  let url: string;
  try {
    ({ url } = await openBillingPortal({ orgSlug }));
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }

  redirect(url);
}
