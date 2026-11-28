"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export interface OrganisationOption {
  id: string
  name: string
  slug: string
}

export interface OrgSwitcherProps {
  organisations: OrganisationOption[]
}

/**
 * The active organisation is derived from the URL (`/organisations/<slug>/...`)
 * so the switcher never disagrees with the route that is actually rendered.
 */
function resolveActiveSlug(
  pathname: string,
  organisations: OrganisationOption[]
): string | undefined {
  const segments = pathname.split("/").filter(Boolean)
  const marker = segments.indexOf("organisations")
  const fromPath = marker >= 0 ? segments[marker + 1] : undefined

  if (fromPath && organisations.some((org) => org.slug === fromPath)) {
    return fromPath
  }

  return organisations[0]?.slug
}

function OrgSwitcher({ organisations }: OrgSwitcherProps) {
  const pathname = usePathname() ?? ""
  const activeSlug = resolveActiveSlug(pathname, organisations)
  const active =
    organisations.find((org) => org.slug === activeSlug) ?? organisations[0]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-between gap-2 overflow-hidden"
          aria-label={
            active ? `Current organisation: ${active.name}` : "Select organisation"
          }
        >
          <span className="flex min-w-0 items-center gap-2">
            <Building2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate text-sm font-medium">
              {active?.name ?? "No organisation"}
            </span>
          </span>
          <ChevronsUpDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Organisations</DropdownMenuLabel>
        <DropdownMenuSeparator />

        {organisations.length === 0 ? (
          <DropdownMenuItem disabled>No organisations yet</DropdownMenuItem>
        ) : (
          organisations.map((org) => {
            const isActive = org.slug === active?.slug

            return (
              <DropdownMenuItem key={org.id} asChild>
                <Link
                  href={`/organisations/${org.slug}`}
                  aria-current={isActive ? "true" : undefined}
                  className="flex w-full items-center justify-between gap-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{org.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {org.slug}
                    </span>
                  </span>
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0",
                      isActive ? "opacity-100" : "opacity-0"
                    )}
                  />
                </Link>
              </DropdownMenuItem>
            )
          })
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            href="/organisations/new"
            className="flex w-full items-center gap-2 text-sm"
          >
            <Plus aria-hidden="true" className="size-4" />
            New organisation
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { OrgSwitcher }
