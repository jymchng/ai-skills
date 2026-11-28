import { Badge, type BadgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ProjectStatus = "active" | "archived" | "completed";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

const PROJECT_STATUS_VARIANTS: Record<ProjectStatus, NonNullable<BadgeVariants["variant"]>> = {
  active: "default",
  completed: "secondary",
  archived: "outline",
};

export interface ProjectStatusBadgeProps {
  status: ProjectStatus;
  className?: string;
}

function ProjectStatusBadge({ status, className }: ProjectStatusBadgeProps) {
  return (
    <Badge variant={PROJECT_STATUS_VARIANTS[status]} className={cn(className)}>
      {PROJECT_STATUS_LABELS[status]}
    </Badge>
  );
}

export { ProjectStatusBadge };
