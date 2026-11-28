"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Circle,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type { NavItem } from "@/types"

/**
 * Icons are resolved from a name string so navigation can stay plain,
 * serialisable data that a server component is free to build.
 */
const ICONS: Record<string, LucideIcon> = {
  Circle,
  CreditCard,
  FolderKanban,
  LayoutDashboard,
  Settings,
  Users,
}

function resolveIcon(name?: string): LucideIcon {
  if (!name) return Circle

  const direct = ICONS[name]
  if (direct) return direct

  // Tolerate "folder-kanban", "folderKanban" and "Folder Kanban".
  const normalised = name.replace(/[-_\s]/g, "").toLowerCase()
  const match = Object.entries(ICONS).find(
    ([key]) => key.toLowerCase() === normalised
  )

  return match ? match[1] : Circle
}

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href

  const href = item.href === "/" ? "/" : item.href.replace(/\/$/, "")

  return pathname === href || pathname.startsWith(`${href}/`)
}

export interface AppSidebarProps {
  items: NavItem[]
}

function AppSidebar({ items }: AppSidebarProps) {
  const pathname = usePathname() ?? ""

  return (
    <aside
      data-slot="app-sidebar"
      aria-label="Sidebar"
      className="flex h-full w-full flex-col gap-6 border-r border-border bg-card px-3 py-4 text-card-foreground"
    >
      <Link
        href="/"
        className="flex items-center gap-2 rounded-md px-2 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span aria-hidden="true" className="size-6 rounded-md bg-primary" />
        <span className="text-sm font-semibold tracking-tight">Workspace</span>
      </Link>

      <nav aria-label="Main navigation" className="min-w-0 flex-1">
        {items.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">
            No navigation items.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {items.map((item) => {
              const Icon = resolveIcon(item.icon)
              const active = isActive(pathname, item)

              return (
                <li key={`${item.href}::${item.label}`}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      active
                        ? "bg-secondary text-secondary-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </nav>
    </aside>
  )
}

export { AppSidebar }
