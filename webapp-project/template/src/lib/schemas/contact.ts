import { z } from "zod";

/**
 * Contact-form contract, shared by the Server Action and the form component.
 *
 * `website` is the honeypot: it is rendered off-screen and hidden from assistive
 * technology, so humans leave it empty and naive bots fill it in. The schema
 * rejects any non-empty value.
 */
export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(100, "Names are limited to 100 characters."),
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address.")
    .max(254, "That email address is too long.")
    .email("Enter a valid email address."),
  message: z
    .string()
    .trim()
    .min(10, "Write a message of at least 10 characters.")
    .max(2000, "Messages are limited to 2000 characters."),
  website: z.string().max(0, "Leave this field empty."),
});

export type ContactInput = z.infer<typeof contactSchema>;

export type ContactField = "name" | "email" | "message";

export interface ContactFormState {
  status: "idle" | "success" | "error" | "fallback";
  message?: string;
  fieldErrors?: Partial<Record<ContactField, string>>;
  /** Echoed back (React escapes it) so a failed submit does not lose the text. */
  values?: { name: string; email: string; message: string };
  /** Only set for `fallback`: a `mailto:` URL built on the server. */
  mailto?: string;
}

export const INITIAL_CONTACT_STATE: ContactFormState = { status: "idle" };
