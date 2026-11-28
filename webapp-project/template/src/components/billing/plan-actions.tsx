"use client";

import { useActionState } from "react";
import { CreditCard, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { openBillingPortalAction, startCheckoutAction } from "@/server/actions/billing";
import type { BillingFormState } from "@/server/actions/billing";

/**
 * Client islands for the billing page.
 *
 * WHY client components at all: `useActionState` is what turns a failed checkout
 * (billing not configured, Stripe down, wrong role) into a message next to the
 * button instead of an unstyled error page. The action itself stays on the
 * server and still performs the authorisation check.
 */

export interface CheckoutButtonProps {
  orgSlug: string;
  planId: string;
  planName: string;
  disabled?: boolean;
}

function CheckoutButton({ orgSlug, planId, planName, disabled = false }: CheckoutButtonProps) {
  const [state, formAction, isPending] = useActionState<BillingFormState, FormData>(
    startCheckoutAction,
    null,
  );

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" className="w-full" disabled={disabled || isPending}>
        {isPending ? (
          <Spinner className="size-4" aria-hidden="true" />
        ) : (
          <CreditCard className="size-4" aria-hidden="true" />
        )}
        {isPending ? "Opening checkout\u2026" : `Upgrade to ${planName}`}
      </Button>
      {state && !state.ok ? (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export interface PortalButtonProps {
  orgSlug: string;
  disabled?: boolean;
}

function PortalButton({ orgSlug, disabled = false }: PortalButtonProps) {
  const [state, formAction, isPending] = useActionState<BillingFormState, FormData>(
    openBillingPortalAction,
    null,
  );

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <Button type="submit" variant="outline" disabled={disabled || isPending}>
        {isPending ? (
          <Spinner className="size-4" aria-hidden="true" />
        ) : (
          <ExternalLink className="size-4" aria-hidden="true" />
        )}
        {isPending ? "Opening the portal\u2026" : "Open billing portal"}
      </Button>
      {state && !state.ok ? (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export { CheckoutButton, PortalButton };
