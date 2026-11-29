"use server";

import "server-only";

import { headers } from "next/headers";

import { env } from "@/lib/env";
import {
  contactSchema,
  type ContactFormState,
  type ContactField,
  type ContactInput,
} from "@/lib/schemas/contact";
import { siteConfig } from "@/lib/site-config";
import { contactLimiter } from "@/server/rate-limit";

/**
 * Contact-form Server Action. Works as a plain HTML form post (progressive
 * enhancement); `useActionState` only adds in-place status updates.
 *
 * Order matters: honeypot, rate limit, Zod validation, then delivery. Messages
 * are never stored here: they are POSTed to `CONTACT_WEBHOOK_URL` when set, and
 * otherwise the visitor gets a `mailto:` link, so nothing is silently dropped
 * or kept.
 */

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function buildMailto(input: Pick<ContactInput, "name" | "message">): string {
  const subject = encodeURIComponent(`Message from ${input.name}`);
  const body = encodeURIComponent(input.message);
  return `mailto:${siteConfig.contactEmail}?subject=${subject}&body=${body}`;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip") || "unknown";
}

export async function submitContact(
  _previous: ContactFormState,
  form: FormData,
): Promise<ContactFormState> {
  // A filled honeypot gets a fake success so bots learn nothing; nothing is sent.
  if (text(form, "website") !== "") {
    return { status: "success", message: "Thanks. Your message was sent." };
  }

  const values = {
    name: text(form, "name"),
    email: text(form, "email"),
    message: text(form, "message"),
  };

  const limit = contactLimiter.check(await clientKey());
  if (!limit.success) {
    return {
      status: "error",
      message: `Too many messages. Try again in ${Math.ceil(limit.retryAfter / 60)} minute(s).`,
      values,
    };
  }

  const parsed = contactSchema.safeParse({ ...values, website: "" });
  if (!parsed.success) {
    const fieldErrors: Partial<Record<ContactField, string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if ((key === "name" || key === "email" || key === "message") && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return { status: "error", message: "Check the highlighted fields.", fieldErrors, values };
  }

  const { name, email, message } = parsed.data;

  if (!env.CONTACT_WEBHOOK_URL) {
    return {
      status: "fallback",
      message: `Messages are not delivered automatically on this site. Send it by email to ${siteConfig.contactEmail}.`,
      mailto: buildMailto({ name, message }),
      values,
    };
  }

  try {
    const response = await fetch(env.CONTACT_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, email, message, receivedAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`webhook responded ${response.status}`);
  } catch {
    return {
      status: "error",
      message: `We could not send your message. Please email ${siteConfig.contactEmail} instead.`,
      values,
    };
  }

  return { status: "success", message: "Thanks. Your message was sent." };
}
