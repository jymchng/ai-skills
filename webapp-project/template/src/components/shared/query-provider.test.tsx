import * as React from "react";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { QueryProvider } from "@/components/shared/query-provider";

let observed: QueryClient | undefined;

function Probe() {
  observed = useQueryClient();

  return <p>cache ready</p>;
}

describe("QueryProvider", () => {
  it("renders its children", () => {
    render(
      <QueryProvider>
        <p>dashboard</p>
      </QueryProvider>,
    );

    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });

  it("gives descendants a real query client", () => {
    render(
      <QueryProvider>
        <Probe />
      </QueryProvider>,
    );

    expect(observed).toBeInstanceOf(QueryClient);
  });

  it("keeps one query client across re-renders", () => {
    const { rerender } = render(
      <QueryProvider>
        <Probe />
      </QueryProvider>,
    );
    const first = observed;

    rerender(
      <QueryProvider>
        <Probe />
      </QueryProvider>,
    );

    expect(observed).toBe(first);
  });

  it("omits the devtools outside development", () => {
    render(
      <QueryProvider>
        <p>dashboard</p>
      </QueryProvider>,
    );

    // `ReactQueryDevtools` renders a launcher button; tests run with
    // NODE_ENV=test, so the provider must not mount it.
    expect(screen.queryByRole("button", { name: /react query/i })).not.toBeInTheDocument();
  });
});
