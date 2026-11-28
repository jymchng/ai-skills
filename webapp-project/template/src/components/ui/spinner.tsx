"use client"

import * as React from "react"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"

export interface SpinnerProps
  extends Omit<React.ComponentProps<"span">, "children"> {
  label?: string
}

function Spinner({ label = "Loading", className, ...props }: SpinnerProps) {
  return (
    <span
      data-slot="spinner"
      role="status"
      aria-live="polite"
      className={cn("inline-flex items-center gap-2", className)}
      {...props}
    >
      <Loader2
        aria-hidden="true"
        className="size-4 animate-spin text-muted-foreground"
      />
      <span className="sr-only">{label}</span>
    </span>
  )
}

export { Spinner }
