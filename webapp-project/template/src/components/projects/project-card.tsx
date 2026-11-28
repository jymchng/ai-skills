import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  PROJECT_STATUS_LABELS,
  ProjectStatusBadge,
  type ProjectStatus,
} from "@/components/projects/project-status-badge"

export interface ProjectCardProject {
  id: string
  name: string
  description: string | null
  status: string
  createdAt: Date
  updatedAt: Date
}

export interface ProjectCardProps {
  project: ProjectCardProject
  /** When omitted the card renders as static content rather than a link. */
  href?: string
  className?: string
}

const dateFormatter = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

function formatDate(value: Date): string {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? "\u2014" : dateFormatter.format(date)
}

function isProjectStatus(value: string): value is ProjectStatus {
  return Object.prototype.hasOwnProperty.call(PROJECT_STATUS_LABELS, value)
}

function ProjectCard({ project, href, className }: ProjectCardProps) {
  const body = (
    <Card
      data-slot="project-card"
      className={cn(
        "h-full gap-4 py-4 transition-colors",
        href &&
          "hover:border-ring/60 hover:bg-accent/40 focus-within:border-ring/60",
        className
      )}
    >
      <CardHeader className="gap-1 px-4">
        <div className="flex items-start justify-between gap-3">
          <CardTitle className="min-w-0 text-base leading-snug">
            <span className="line-clamp-2 break-words">{project.name}</span>
          </CardTitle>
          <div className="flex shrink-0 items-center gap-2">
            {isProjectStatus(project.status) ? (
              <ProjectStatusBadge status={project.status} />
            ) : (
              <span className="text-xs text-muted-foreground">
                {project.status}
              </span>
            )}
            {href ? (
              <ArrowUpRight
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
            ) : null}
          </div>
        </div>
        <CardDescription className="line-clamp-2 text-sm">
          {project.description?.trim() ? project.description : "No description yet."}
        </CardDescription>
      </CardHeader>

      <CardContent className="px-4">
        <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <dt>Updated</dt>
            <dd className="text-foreground/80">
              <time dateTime={new Date(project.updatedAt).toISOString()}>
                {formatDate(project.updatedAt)}
              </time>
            </dd>
          </div>
          <div className="flex items-center gap-1">
            <dt>Created</dt>
            <dd className="text-foreground/80">
              <time dateTime={new Date(project.createdAt).toISOString()}>
                {formatDate(project.createdAt)}
              </time>
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )

  if (!href) {
    return body
  }

  return (
    <Link
      href={href}
      className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      aria-label={`Open project ${project.name}`}
    >
      {body}
    </Link>
  )
}

export { ProjectCard }
