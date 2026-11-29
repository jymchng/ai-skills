import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProjectCard } from "./project-card";

const createdAt = new Date("2024-01-02T03:04:05.000Z");
const updatedAt = new Date("2024-02-03T04:05:06.000Z");

function project(overrides: Partial<Parameters<typeof ProjectCard>[0]["project"]> = {}) {
  return {
    id: "p-1",
    name: "Website redesign",
    description: "Rebuild the marketing site.",
    status: "active",
    createdAt,
    updatedAt,
    ...overrides,
  };
}

describe("ProjectCard", () => {
  it("renders the name, description, status badge and both timestamps", () => {
    const { container } = render(<ProjectCard project={project()} />);

    expect(screen.getByText("Website redesign")).toBeInTheDocument();
    expect(screen.getByText("Rebuild the marketing site.")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.getByText("Created")).toBeInTheDocument();

    const times = container.querySelectorAll("time");
    expect(times).toHaveLength(2);
    expect(times[0]).toHaveAttribute("dateTime", updatedAt.toISOString());
    expect(times[1]).toHaveAttribute("dateTime", createdAt.toISOString());
  });

  it("wraps the card in a labelled link when href is provided", () => {
    render(<ProjectCard project={project()} href="/acme/projects/p-1" />);

    const link = screen.getByRole("link", { name: "Open project Website redesign" });
    expect(link).toHaveAttribute("href", "/acme/projects/p-1");
    expect(link.querySelector('[data-slot="project-card"]')).not.toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("renders a plain card when no href is provided", () => {
    const { container } = render(<ProjectCard project={project()} />);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="project-card"]')).toBeInTheDocument();
  });

  it("falls back to placeholder copy when the description is blank", () => {
    const { rerender } = render(<ProjectCard project={project({ description: null })} />);
    expect(screen.getByText("No description yet.")).toBeInTheDocument();

    rerender(<ProjectCard project={project({ description: "   " })} />);
    expect(screen.getByText("No description yet.")).toBeInTheDocument();
  });

  it("shows a raw status it does not recognise instead of a badge", () => {
    render(<ProjectCard project={project({ status: "paused" })} />);

    expect(screen.getByText("paused")).toBeInTheDocument();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
  });

  it("accepts string timestamps as well as dates", () => {
    const { container } = render(
      <ProjectCard
        project={project({
          createdAt: createdAt.toISOString() as unknown as Date,
          updatedAt: updatedAt.toISOString() as unknown as Date,
        })}
      />,
    );

    const times = container.querySelectorAll("time");
    expect(times[1]).toHaveAttribute("dateTime", createdAt.toISOString());
  });

  it("merges a caller-supplied className onto the card", () => {
    const { container } = render(<ProjectCard project={project()} className="col-span-2" />);

    expect(container.querySelector('[data-slot="project-card"]')).toHaveClass("col-span-2");
  });

  it("wraps the card in a labelled link when href is provided", () => {
    render(<ProjectCard project={project()} href="/acme/projects/p-1" />);

    const link = screen.getByRole("link", { name: "Open project Website redesign" });
    expect(link).toHaveAttribute("href", "/acme/projects/p-1");
    expect(link.querySelector('[data-slot="project-card"]')).not.toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("renders a plain card when no href is provided", () => {
    const { container } = render(<ProjectCard project={project()} />);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="project-card"]')).toBeInTheDocument();
  });

  it("falls back to placeholder copy when the description is blank", () => {
    const { rerender } = render(<ProjectCard project={project({ description: null })} />);
    expect(screen.getByText("No description yet.")).toBeInTheDocument();

    rerender(<ProjectCard project={project({ description: "   " })} />);
    expect(screen.getByText("No description yet.")).toBeInTheDocument();
  });

  it("shows a raw status it does not recognise instead of a badge", () => {
    render(<ProjectCard project={project({ status: "paused" })} />);

    expect(screen.getByText("paused")).toBeInTheDocument();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
  });

  it("accepts string timestamps as well as dates", () => {
    const { container } = render(
      <ProjectCard
        project={project({
          createdAt: createdAt.toISOString() as unknown as Date,
          updatedAt: updatedAt.toISOString() as unknown as Date,
        })}
      />,
    );

    const times = container.querySelectorAll("time");
    expect(times[1]).toHaveAttribute("dateTime", createdAt.toISOString());
  });

  it("merges a caller-supplied className onto the card", () => {
    const { container } = render(<ProjectCard project={project()} className="col-span-2" />);

    expect(container.querySelector('[data-slot="project-card"]')).toHaveClass("col-span-2");
  });
});
