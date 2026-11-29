"use client";

import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { INITIAL_CONTACT_STATE, type ContactFormState } from "@/lib/schemas/contact";
import { submitContact } from "@/server/actions/contact";

/**
 * Posts to the `submitContact` Server Action. `noValidate` keeps validation on
 * the server so the same messages appear with or without JavaScript, and the
 * status region is `aria-live` so screen readers hear the result.
 */
function ContactForm() {
  const [state, formAction, pending] = React.useActionState<ContactFormState, FormData>(
    submitContact,
    INITIAL_CONTACT_STATE,
  );
  const errors = state.fieldErrors ?? {};
  const values = state.status === "success" ? undefined : state.values;

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4" aria-busy={pending}>
      <div role="status" aria-live="polite" data-testid="contact-status">
        {state.status !== "idle" && state.message ? (
          <Alert variant={state.status === "error" ? "destructive" : "default"}>
            <AlertDescription>
              {state.message}{" "}
              {state.status === "fallback" && state.mailto ? (
                <a className="underline" href={state.mailto}>
                  Open your email app
                </a>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="contact-name">Name</Label>
        <Input
          id="contact-name"
          name="name"
          autoComplete="name"
          required
          maxLength={100}
          defaultValue={values?.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "contact-name-error" : undefined}
        />
        {errors.name ? (
          <p id="contact-name-error" className="text-sm text-destructive">
            {errors.name}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="contact-email">Email</Label>
        <Input
          id="contact-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          defaultValue={values?.email}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? "contact-email-error" : undefined}
        />
        {errors.email ? (
          <p id="contact-email-error" className="text-sm text-destructive">
            {errors.email}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="contact-message">Message</Label>
        <Textarea
          id="contact-message"
          name="message"
          rows={6}
          required
          maxLength={2000}
          defaultValue={values?.message}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={errors.message ? "contact-message-error" : undefined}
        />
        {errors.message ? (
          <p id="contact-message-error" className="text-sm text-destructive">
            {errors.message}
          </p>
        ) : null}
      </div>

      {/* Honeypot: off-screen, not focusable, ignored by assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="contact-website">Leave this field empty</label>
        <input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Sending…" : "Send message"}
      </Button>
    </form>
  );
}

export { ContactForm };
