/**
 * REST endpoint for the project slice.
 *
 * WHY a route handler exists next to the Server Actions: the dashboard's client
 * list reads through this endpoint (TanStack Query needs a URL to cache and
 * refetch), and it is the contract a mobile client or an integration would use.
 * Writes stay behind the same authorisation helpers as the actions — a JSON API
 * is not a second, weaker door.
 */

import { NextResponse } from "next/server";
import type { ZodError } from "zod";

import {
  createProjectSchema,
  projectListQuerySchema,
  updateProjectStatusSchema,
} from "@/lib/schemas/project";
import { AuthorisationError } from "@/server/auth/authorisation";
import {
  requireOrganisationAccess,
  type AuthorisedContext,
} from "@/server/auth/organisation-access";
import { findOrganisationBySlug } from "@/server/services/organisations";
import {
  findProject,
  insertProject,
  listProjects,
  updateProjectStatus,
} from "@/server/services/projects";

/** postgres.js needs Node APIs; the edge runtime cannot open a TCP connection. */
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ orgSlug: string }>;
}

/** JSON body helper: a malformed body is a 400, never an unhandled rejection. */
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function validationFailure(error: ZodError): NextResponse {
  return NextResponse.json(
    {
      error: "The request is not valid.",
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    },
    { status: 400 },
  );
}

function authorisationFailure(error: unknown): NextResponse {
  if (error instanceof AuthorisationError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}

/**
 * Resolve the slug and prove membership before anything else happens.
 *
 * Returns a response for "unknown organisation" and lets the authorisation
 * helper throw for "not signed in" / "not a member"; both end up as the same
 * message to the caller, which is deliberate — an outsider must not learn which
 * private slugs exist.
 */
async function authorise(
  orgSlug: string,
): Promise<{ context: AuthorisedContext } | { response: NextResponse }> {
  const organisation = await findOrganisationBySlug(orgSlug);
  if (!organisation) {
    return { response: NextResponse.json({ error: "Organisation not found." }, { status: 404 }) };
  }

  try {
    return { context: await requireOrganisationAccess(organisation.id) };
  } catch (error) {
    return { response: authorisationFailure(error) };
  }
}

/** One page of the organisation's projects; `?status=` and `?page=` are validated. */
export async function GET(request: Request, route: RouteContext): Promise<NextResponse> {
  const { orgSlug } = await route.params;
  const auth = await authorise(orgSlug);
  if ("response" in auth) return auth.response;

  const parsed = projectListQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) return validationFailure(parsed.error);

  const page = await listProjects({
    organisationId: auth.context.organisation.id,
    status: parsed.data.status,
    page: parsed.data.page,
  });

  return NextResponse.json(page, { headers: { "cache-control": "private, no-store" } });
}

/** Creates a project in the organisation named by the path. */
export async function POST(request: Request, route: RouteContext): Promise<NextResponse> {
  const { orgSlug } = await route.params;
  const auth = await authorise(orgSlug);
  if ("response" in auth) return auth.response;

  const parsed = createProjectSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationFailure(parsed.error);

  // The path is authoritative: a body naming a different organisation is a
  // client bug, not a way to write into a second tenant.
  if (parsed.data.orgSlug.toLowerCase() !== auth.context.organisation.slug.toLowerCase()) {
    return NextResponse.json(
      { error: "The body's orgSlug does not match the URL." },
      { status: 400 },
    );
  }

  const project = await insertProject({
    organisationId: auth.context.organisation.id,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    status: parsed.data.status,
    createdBy: auth.context.user.id,
  });

  if (!project) {
    return NextResponse.json({ error: "The project could not be created." }, { status: 500 });
  }

  return NextResponse.json(project, { status: 201 });
}

/** Changes one project's status; used by the optimistic toggle in the list. */
export async function PATCH(request: Request, route: RouteContext): Promise<NextResponse> {
  const { orgSlug } = await route.params;
  const auth = await authorise(orgSlug);
  if ("response" in auth) return auth.response;

  const parsed = updateProjectStatusSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationFailure(parsed.error);

  const existing = await findProject({
    organisationId: auth.context.organisation.id,
    projectId: parsed.data.projectId,
  });
  if (!existing) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const project = await updateProjectStatus({
    organisationId: auth.context.organisation.id,
    projectId: parsed.data.projectId,
    status: parsed.data.status,
  });

  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  return NextResponse.json(project);
}
