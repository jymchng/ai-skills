"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";

import { createProjectSchema } from "@/lib/schemas/project";
import { requireSession } from "@/server/auth/session";
import { findMembershipRole, findOrganisationBySlug } from "@/server/services/organisations";
import { insertProject } from "@/server/services/projects";
import type { ActionResult } from "@/types";

/**
 * The write half of the projects slice.
 *
 * WHY the tenant is re-derived from the submitted `orgSlug` instead of trusted
 * from the URL: a Server Action is a public POST endpoint. Anyone can call it with
 * any body, so the slug identifies *which* workspace the caller is acting on, and
 * the membership lookup below decides whether they may. Reading the slug from the
 * session alone would break the multi-workspace case (a user can belong to
 * several organisations and switch between them without re-authenticating).
 *
 * WHY `"use server"` at the top and only `async` exports: Next compiles this file
 * into RPC stubs, so every export is a callable endpoint. Types stay unexported,
 * and no secret may cross this boundary.
 *
 * The validation schema and the data access live outside this file (in
 * `lib/schemas/project` and `server/services/projects`) so the REST route can
 * enforce exactly the same rules without importing an RPC module.
 */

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
 * Create a project in the organisation named by the hidden `orgSlug` field.
 *
 * Used through React's `useActionState`, so a validation failure is returned as
 * data (and rendered next to the form) while success redirects to the new
 * project. Throwing instead would replace the user's input with an error page.
 */
export async function createProject(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const session = await requireSession({ returnTo: "/dashboard" });

  const parsed = createProjectSchema.safeParse({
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

  const organisation = await findOrganisationBySlug(parsed.data.orgSlug);

  // Deliberately identical for "missing" and "not a member": the action must not
  // tell an outsider whether a private slug exists.
  if (!organisation) {
    return { ok: false, error: "You do not have access to that organisation." };
  }

  const role = await findMembershipRole({
    organisationId: organisation.id,
    userId: session.user.id,
  });

  if (role === null) {
    return { ok: false, error: "You do not have access to that organisation." };
  }

  const created = await insertProject({
    organisationId: organisation.id,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    status: parsed.data.status,
    createdBy: session.user.id,
  });

  if (!created) {
    return { ok: false, error: "The project could not be created. Please try again." };
  }

  // The list is server-rendered and cached per request: without this the user
  // would land on the project page and see a stale list on the way back.
  revalidatePath(`/${organisation.slug}/projects`);

  // `redirect` throws, so it must stay outside any try/catch that swallows.
  redirect(`/${organisation.slug}/projects/${created.id}`);
}
