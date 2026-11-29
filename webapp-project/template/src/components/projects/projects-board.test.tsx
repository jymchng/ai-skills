"use client";

import type { ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectsBoard } from "./projects-board";

type BoardProps = ComponentProps<typeof ProjectsBoard>;
type BoardPage = BoardProps["initialPage"];

interface Row {
  id: string;
  name: string;
  description: string | null;
  status: string;
}

const createdAt = "2024-01-02T03:04:05.000Z";
const updatedAt = "2024-02-03T04:05:06.000Z";

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function toPage(rows: readonly Row[]): BoardPage {
  return {
    items: rows.map((row) => ({ ...row, createdAt, updatedAt })),
    page: 1,
    pageSize: 9,
    total: rows.length,
    totalPages: 1,
  } as unknown as BoardPage;
}

interface Backend {
  rows: Row[];
  listUrls: string[];
  patches: { projectId?: string; status?: string }[];
  failList: number | null;
  failPatch: { status: number; error: string } | null;
  patchWithoutJson: number | null;
}

/**
 * A tiny in-memory stand-in for the projects endpoint.
 *
 * WHY `fetch` is stubbed instead of using the shared MSW handlers: the board
 * fetches a *relative* URL, and Node's `fetch` refuses to parse one without a
 * base, so the request never reaches MSW. Stubbing keeps the test on the real
 * network boundary the component actually talks to.
 */
function installBackend(rows: readonly Row[]): Backend {
  const backend: Backend = {
    rows: rows.map((row) => ({ ...row })),
    listUrls: [],
    patches: [],
    failList: null,
    failPatch: null,
    patchWithoutJson: null,
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();

    if (method === "PATCH") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        projectId?: string;
        status?: string;
      };
      backend.patches.push(body);

      if (backend.patchWithoutJson !== null) {
        return new Response("upstream exploded", {
          status: backend.patchWithoutJson,
          headers: { "content-type": "text/plain" },
        });
      }
      if (backend.failPatch !== null) {
        return json({ error: backend.failPatch.error }, backend.failPatch.status);
      }

      const row = backend.rows.find((candidate) => candidate.id === body.projectId);
      if (!row || typeof body.status !== "string") {
        return json({ error: "projectId and status are required." }, 400);
      }
      row.status = body.status;
      return json({ ...row, createdAt, updatedAt });
    }

    backend.listUrls.push(url);
    if (backend.failList !== null) return json({ error: "boom" }, backend.failList);
    return json(toPage(backend.rows));
  });

  return backend;
}

const seed: Row[] = [
  {
    id: "p-1",
    name: "Website redesign",
    description: "Rebuild the marketing site.",
    status: "active",
  },
  { id: "p-2", name: "Q3 report", description: null, status: "archived" },
];

function renderBoard(
  initialPage: BoardPage,
  filters: BoardProps["filters"] = { page: 1 },
): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectsBoard orgSlug="acme" filters={filters} initialPage={initialPage} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ProjectsBoard", () => {
  it("renders one linked card per project with its status and dates", async () => {
    installBackend(seed);

    renderBoard(toPage(seed));

    const first = await screen.findByRole("link", { name: "Open project Website redesign" });
    expect(first).toHaveAttribute("href", "/acme/projects/p-1");
    expect(await screen.findByRole("link", { name: "Open project Q3 report" })).toHaveAttribute(
      "href",
      "/acme/projects/p-2",
    );

    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByText("No description yet.")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);

    const times = document.querySelectorAll("time");
    expect(times).toHaveLength(4);
    expect(times[0]).toHaveAttribute("dateTime", updatedAt);
  });

  it("renders an empty list when the organisation has no projects", async () => {
    installBackend([]);

    renderBoard(toPage([]));

    expect(await screen.findByRole("list")).toBeEmptyDOMElement();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("shows an error state with the HTTP status and recovers on retry", async () => {
    const backend = installBackend(seed);
    backend.failList = 500;

    renderBoard(toPage(seed));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The project list could not be loaded (HTTP 500).",
    );

    backend.failList = null;
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("link", { name: "Open project Website redesign" }),
    ).toBeInTheDocument();
    expect(backend.listUrls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("archives an active project and offers to restore it", async () => {
    const backend = installBackend(seed);
    const user = userEvent.setup();

    renderBoard(toPage(seed));

    await user.click(
      await screen.findByRole("button", { name: "Archive project Website redesign" }),
    );

    await waitFor(() =>
      expect(backend.patches).toEqual([{ projectId: "p-1", status: "archived" }]),
    );
    expect(
      await screen.findByRole("button", { name: "Restore project Website redesign" }),
    ).toBeEnabled();
    expect(backend.rows[0]?.status).toBe("archived");
    const [archivedItem] = screen.getAllByRole("listitem");
    expect(within(archivedItem as HTMLElement).getByText("Archived")).toBeInTheDocument();
  });

  it("restores an archived project", async () => {
    const backend = installBackend(seed);
    const user = userEvent.setup();

    renderBoard(toPage(seed));

    await user.click(await screen.findByRole("button", { name: "Restore project Q3 report" }));

    await waitFor(() => expect(backend.patches).toEqual([{ projectId: "p-2", status: "active" }]));
    expect(await screen.findByRole("button", { name: "Archive project Q3 report" })).toBeEnabled();
  });

  it("keeps the previous status when the update is rejected", async () => {
    const backend = installBackend(seed);
    backend.failPatch = { status: 403, error: "Only owners can archive projects." };
    const user = userEvent.setup();

    const { container } = renderBoard(toPage(seed));

    await user.click(
      await screen.findByRole("button", { name: "Archive project Website redesign" }),
    );

    expect(await screen.findByText("Only owners can archive projects.")).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Archive project Website redesign" }),
    ).toBeEnabled();
    expect(backend.rows[0]?.status).toBe("active");
    await waitFor(() =>
      expect(container.querySelector("div[aria-busy]")).toHaveAttribute("aria-busy", "false"),
    );
  });

  it("falls back to an HTTP message when the rejection has no JSON body", async () => {
    const backend = installBackend(seed);
    backend.patchWithoutJson = 502;
    const user = userEvent.setup();

    renderBoard(toPage(seed));

    await user.click(await screen.findByRole("button", { name: "Restore project Q3 report" }));

    expect(
      await screen.findByText("The project could not be updated (HTTP 502)."),
    ).toBeInTheDocument();
  });

  it("sends the active filters to the API and omits the defaults", async () => {
    const backend = installBackend(seed);

    renderBoard(toPage(seed), { status: "archived", page: 2 });

    await screen.findByRole("link", { name: "Open project Website redesign" });
    expect(backend.listUrls[0]).toContain("status=archived");
    expect(backend.listUrls[0]).toContain("page=2");

    const defaults = installBackend(seed);
    renderBoard(toPage(seed), { page: 1 });

    await waitFor(() => expect(defaults.listUrls.length).toBeGreaterThan(0));
    expect(defaults.listUrls[0]).not.toContain("status=");
    expect(defaults.listUrls[0]).not.toContain("page=");
  });
});
