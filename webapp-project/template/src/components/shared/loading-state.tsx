import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export interface LoadingStateProps {
  rows?: number;
  label?: string;
  className?: string;
}

function LoadingState({ rows = 3, label = "Loading", className }: LoadingStateProps) {
  const safeRows = Math.max(1, Math.trunc(rows));

  return (
    <div
      data-slot="loading-state"
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn("flex w-full flex-col gap-3", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: safeRows }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex w-full flex-col gap-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export { LoadingState };
