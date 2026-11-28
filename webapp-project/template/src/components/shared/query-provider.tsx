"use client"

import * as React from "react"
import { QueryClientProvider } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"

import { makeQueryClient } from "@/lib/query-client"

export interface QueryProviderProps {
  children: React.ReactNode
}

function QueryProvider({ children }: QueryProviderProps) {
  // One QueryClient per browser session: useState keeps the instance stable
  // across re-renders without sharing it between requests on the server.
  const [queryClient] = React.useState(() => makeQueryClient())

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {process.env.NODE_ENV === "development" ? (
        <ReactQueryDevtools initialIsOpen={false} />
      ) : null}
    </QueryClientProvider>
  )
}

export { QueryProvider }
