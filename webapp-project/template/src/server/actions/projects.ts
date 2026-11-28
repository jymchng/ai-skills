"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { memberships, organisations, ProjectStatus, projects } from "@/db/schema";
import { requireSession } from "@/server/auth/session";
import type { ActionResult } from "@/types";

/**
 * Server Actions for the projects slice — the write half of the CRUD example.
 *
 * WHY the tenant is re-derived from the `orgSlug` field instead of trusted from
 * the URL: a Server Action is a public POST endpoint. Anyone can call it with any
 * body, so the slug identifies *which* workspace the caller is acting on, and the
 * membership join below decides whether they may. Reading the slug from the
 * session alone would break the multi-workspace case (a user can belong to
 * several organisations and switch between them without re-authenticating).
 *
 * WHY `"use server"` at the top and exported `async` functions: Next compiles
 * this file into RPC stubs, so every export is a callable endpoint. Nothing
 * secret may be exported from here — types and constants stay unexported.
 */

const projectInput = z.object({
  orgSlug: z
    .string()
    .min(1, "The organisation is required.")
    .max(120, "That organisation slug is too long.")
    .regex(/^[a-z0-9][a-z0-9-]*$/i, "That organisation slug is not valid."),
  name: z
    .string()
    .trim()
    .min(1, "Give the project a name.")
    .max(120, "Project names are limited to 120 characters."),
  description: z
    .string()
    .trim()
    .max(1000, "Descriptions are limited to 1000 characters.")
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
  status: z
    .enum([ProjectStatus.active, ProjectStatus.archived, ProjectStatus.completed])
    .default(ProjectStatus.active),
});

type ProjectField = "orgSlug" | "name" | "description" | "status";

function fieldErrors(error: z.ZodError): Partial<Record<ProjectField, string[]>> {
  const errors: Partial<Record<ProjectField, string[]>> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key !== "string") continue;
    const bucket = (errors[key as ProjectField] ??= []);
    bucket.push(issue.message);
  }
  return errors;
}

/**
 * Resolve the organisation the caller is allowed to write to.
 *
 * Returns `null` for "no such organisation" and for "not a member" alike: the
 * action must not tell an outsider whether a private slug exists, which is the
 * same reason the dashboard pages answer `notFound()` in both cases.
 */
async function resolveWritableOrganisation(orgSlug: string, userId: string) {
  const organisation = await db.query.organisations.findFirst({
    where: and(eq(organisations.slug, orgSlug)),
    columns: { id: true, slug: true },
  });

  if (!organisation) return null;

  const membership = await db.query.memberships.findFirst({
    where: and(eq(memberships.organisationId, organisation.id), eq(memberships.userId, userId)),
    columns: { role: true },
  });

  if (!membership) return null;

  return { organisation, role: membership.role };
}

/**
 * Create a project in the organisation named by the hidden `orgSlug` field.
 *
 * Used through React's `useActionState`, so a validation failure is returned as
 * data (and rendered next to the form) while success redirects to the new
 * project. Throwing instead would replace the user's input with an error page.
 */
export async function createProject(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const session = await requireSession({ returnTo: "/dashboard" });

  const parsed = projectInput.safeParse({
    orgSlug: formData.get("orgSlug") ?? "",
    name: formData.get("name") ?? "",
    description: formData.get("description") ?? undefined,
    status: formData.get("status") ?? undefined,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Check the highlighted fields and try again.",
      fieldErrors: fieldErrors(parsed.error),
    };
  }

  const access = await resolveWritableOrganisation(parsed.data.orgSlug, session.user.id);
  if (!access) {
    // Deliberately identical for "missing" and "not a member".
    return { ok: false, error: "You do not have access to that organisation." };
  }

  const [created] = await db
    .insert(projects)
    .values({
      organisationId: access.organisation.id,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      status: parsed.data.status,
      createdBy: session.user.id,
    })
    .returning({ id: projects.id });

  if (!created) {
    return { ok: false, error: "The project could not be created. Please try again." };
  }

  // The list is server-rendered and cached per request: without this the user
  // would land on the project page and see a stale list on the way back.
  revalidatePath(`/${access.organisation.slug}/projects`);

  // `redirect` throws, so it must stay outside any try/catch that swallows.
  redirect(`/${access.organisation.slug}/projects/${created.id}`);
}
