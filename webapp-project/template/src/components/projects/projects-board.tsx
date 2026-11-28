"use client";

import { Archive, ArchiveRestore } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorState } from "@/components/shared/error-state";
import { ProjectCard } from "@/components/projects/project-card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { queryKeys } from "@/lib/query-keys";
import type { Paginated } from "@/types";

/**
 * The dashboard list, hydrated from the server and kept fresh by TanStack Query.
 *
 * WHY `initialData` instead of a server-side dehydrate/hydrate dance: the page
 * already has the exact rows for this request, so passing them in gives the first
 * paint real content with no loading state and no extra round trip. The same
 * query key is then revalidated in the background.
 *
 * WHY the status toggle is optimistic: archiving is a single-field change the
 * user can already see in the badge. Waiting for a round trip before flipping a
 * badge makes the UI feel broken, so the cache is patched immediately and rolled
 * back to the previous page snapshot if the request fails.
 */

/** A project as it travels over JSON (dates serialised to ISO strings). */
export interface ProjectDto {
  id: string;
  name: string;
  description: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectsBoardFilters {
  status?: string | undefined;
  page: number;
}

export interface ProjectsBoardProps {
  orgSlug: string;
  filters: ProjectsBoardFilters;
  initialPage: Paginated<ProjectDto>;
}

function projectsUrl(orgSlug: string, filters: ProjectsBoardFilters): string {
  const search = new URLSearchParams();
  if (filters.status) search.set("status", filters.status);
  if (filters.page > 1) search.set("page", String(filters.page));
  const query = search.toString();
  return `/api/organisations/${encodeURIComponent(orgSlug)}/projects${query ? `?${query}` : ""}`;
}

async function fetchProjects(
  orgSlug: string,
  filters: ProjectsBoardFilters,
): Promise<Paginated<ProjectDto>> {
  const response = await fetch(projectsUrl(orgSlug, filters), {
    headers: { accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`The project list could not be loaded (HTTP ${response.status}).`);
  }

  return (await response.json()) as Paginated<ProjectDto>;
}

async function patchProjectStatus(
  orgSlug: string,
  input: { id: string; status: string },
): Promise<ProjectDto> {
  const response = await fetch(projectsUrl(orgSlug, { page: 1 }), {
    method: "PATCH",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ projectId: input.id, status: input.status }),
  });

  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(
      problem?.error ?? `The project could not be updated (HTTP ${response.status}).`,
    );
  }

  return (await response.json()) as ProjectDto;
}

/** Replaces one row's status inside a cached page, leaving the rest untouched. */
function withStatus(
  page: Paginated<ProjectDto> | undefined,
  id: string,
  status: string,
): Paginated<ProjectDto> | undefined {
  if (!page) return page;
  return {
    ...page,
    items: page.items.map((item) => (item.id === id ? { ...item, status } : item)),
  };
}

function ProjectsBoard({ orgSlug, filters, initialPage }: ProjectsBoardProps) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.projects.list(orgSlug, filters);

  const { data, error, isError, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () => fetchProjects(orgSlug, filters),
    initialData: initialPage,
  });

  const statusMutation = useMutation({
    mutationFn: (input: { id: string; status: string }) => patchProjectStatus(orgSlug, input),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Paginated<ProjectDto>>(queryKey);
      queryClient.setQueryData<Paginated<ProjectDto>>(queryKey, (current) =>
        withStatus(current, input.id, input.status),
      );
      return { previous };
    },
    onError: (_error, _input, context) => {
      // Put the snapshot back: a failed PATCH must not leave a row lying about
      // its status until the next refetch.
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  if (isError) {
    return (
      <ErrorState
        title="Projects could not be loaded"
        description={error instanceof Error ? error.message : "Please try again."}
        onRetry={() => void refetch()}
      />
    );
  }

  const projects = data?.items ?? [];

  return (
    <div className="space-y-3" aria-busy={isFetching || statusMutation.isPending}>
      {statusMutation.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {statusMutation.error instanceof Error
            ? statusMutation.error.message
            : "The project could not be updated."}
        </p>
      ) : null}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => {
          const isArchived = project.status === "archived";
          const isMutating =
            statusMutation.isPending && statusMutation.variables?.id === project.id;

          return (
            <li key={project.id} className="flex flex-col gap-2">
              <ProjectCard
                project={{
                  ...project,
                  createdAt: new Date(project.createdAt),
                  updatedAt: new Date(project.updatedAt),
                }}
                href={`/${orgSlug}/projects/${project.id}`}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                disabled={isMutating}
                aria-label={`${isArchived ? "Restore" : "Archive"} project ${project.name}`}
                onClick={() =>
                  statusMutation.mutate({
                    id: project.id,
                    status: isArchived ? "active" : "archived",
                  })
                }
              >
                {isMutating ? (
                  <Spinner className="size-4" aria-hidden="true" />
                ) : isArchived ? (
                  <ArchiveRestore className="size-4" aria-hidden="true" />
                ) : (
                  <Archive className="size-4" aria-hidden="true" />
                )}
                {isArchived ? "Restore" : "Archive"}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export { ProjectsBoard };
