import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FolderKanban, Plus } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { ProjectsBoard, type ProjectDto } from "@/components/projects/projects-board";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { projectPageSchema, projectStatusSchema } from "@/lib/schemas/project";
import { findOrganisationBySlug } from "@/server/services/organisations";
import { listProjects } from "@/server/services/projects";
import { ProjectStatus } from "@/db/schema";

export const metadata: Metadata = {
  title: "Projects",
};

type ProjectsPageProps = {
  params: Promise<{ orgSlug: string }>;
  // Next 15: search params are async too.
  searchParams: Promise<{ status?: string; page?: string }>;
};

/** ISO strings, because this is the shape the REST endpoint returns as well. */
function toDto(project: {
  id: string;
  name: string;
  description: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): ProjectDto {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

/**
 * Tenant-scoped project list.
 *
 * The page owns three jobs and delegates the rest: resolve the slug to a tenant
 * (404 for unknown *and* soft-deleted), validate the URL filters, and hand the
 * first page to `ProjectsBoard`. The board then keeps the list fresh through the
 * REST endpoint and applies status changes optimistically.
 *
 * WHY the filters are validated against the enum rather than passed through: an
 * arbitrary `?status=` value would either widen the result set or reach Postgres
 * as an invalid enum, and neither should be possible from a URL.
 */
export default async function ProjectsPage({ params, searchParams }: ProjectsPageProps) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);

  const organisation = await findOrganisationBySlug(orgSlug);
  if (!organisation) {
    notFound();
  }

  const parsedStatus = projectStatusSchema.safeParse(query.status);
  const status = parsedStatus.success ? parsedStatus.data : undefined;

  const parsedPage = projectPageSchema.safeParse(query.page ?? 1);
  const page = parsedPage.success ? parsedPage.data : 1;

  const result = await listProjects({
    organisationId: organisation.id,
    status,
    page,
  });

  const allowedStatuses = Object.values(ProjectStatus);
  const base = `/${organisation.slug}/projects`;

  const filterHref = (value?: string) => (value ? `${base}?status=${value}` : base);
  const pageHref = (value: number) => {
    const search = new URLSearchParams();
    if (status) search.set("status", status);
    if (value > 1) search.set("page", String(value));
    const suffix = search.toString();
    return suffix ? `${base}?${suffix}` : base;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          title="Projects"
          description="Every project belongs to this organisation, so listing one is never a cross-tenant read."
        />
        <Button asChild>
          <Link href={`${base}/new`}>
            <Plus className="size-4" aria-hidden="true" />
            New project
          </Link>
        </Button>
      </div>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant={status ? "outline" : "secondary"}>
          <Link href={filterHref()}>All</Link>
        </Button>
        {allowedStatuses.map((value) => (
          <Button
            key={value}
            asChild
            size="sm"
            variant={status === value ? "secondary" : "outline"}
          >
            <Link href={filterHref(value)} className="capitalize">
              {value}
            </Link>
          </Button>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="size-6" aria-hidden="true" />}
          title={status ? `No ${status} projects` : "No projects yet"}
          description={
            status
              ? "Nothing matches this filter. Try a different status or create a project."
              : "Create your first project to start tracking work inside this organisation."
          }
          action={
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus className="size-4" aria-hidden="true" />
                New project
              </Link>
            </Button>
          }
        />
      ) : (
        <ProjectsBoard
          orgSlug={organisation.slug}
          filters={{ status, page: result.page }}
          initialPage={{
            items: result.items.map(toDto),
            page: result.page,
            pageSize: result.pageSize,
            total: result.total,
            totalPages: result.totalPages,
          }}
        />
      )}

      {result.totalPages > 1 ? (
        <nav aria-label="Pagination" className="flex items-center justify-between gap-3 pt-2">
          <p className="text-sm text-muted-foreground">
            Page {result.page} of {result.totalPages} · {result.total} project
            {result.total === 1 ? "" : "s"}
          </p>
          <div className="flex items-center gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(result.page - 1)} rel="prev">
                  Previous
                </Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(result.page + 1)} rel="next">
                  Next
                </Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
