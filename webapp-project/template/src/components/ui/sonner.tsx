"use client";

import type { CSSProperties } from "react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster({ theme: themeOverride, ...props }: ToasterProps) {
  const { theme: activeTheme = "system" } = useTheme();

  return (
    <Sonner
      theme={(themeOverride ?? activeTheme) as NonNullable<ToasterProps["theme"]>}
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as CSSProperties
      }
      {...props}
    />
  );
}

export { Toaster };
