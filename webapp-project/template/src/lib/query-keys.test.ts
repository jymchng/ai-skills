import { describe, expect, it } from "vitest";
import { queryKeys } from "./query-keys";

/**
 * The tenant slug is part of every project key on purpose: a cache entry must
 * never be addressable without the organisation it belongs to.
 */
describe("queryKeys", () => {
  it("namespaces each resource", () => {
    expect(queryKeys.projects.all).toEqual(["projects"]);
    expect(queryKeys.organisations.all).toEqual(["organisations"]);
    expect(queryKeys.billing.all).toEqual(["billing"]);
    expect(queryKeys.session.all).toEqual(["session"]);
  });

  it("scopes project lists by organisation", () => {
    expect(queryKeys.projects.list("acme")).toEqual(["projects", "list", "acme", {}]);
    expect(queryKeys.projects.list("globex")).not.toEqual(queryKeys.projects.list("acme"));
  });

  it("includes filters in the key so pages do not collide", () => {
    const first = queryKeys.projects.list("acme", { status: "active", page: 1 });
    const second = queryKeys.projects.list("acme", { status: "active", page: 2 });
    expect(first).not.toEqual(second);
  });

  it("nests detail keys under their collection", () => {
    expect(queryKeys.projects.detail("acme", "project-1")).toEqual([
      "projects",
      "detail",
      "acme",
      "project-1",
    ]);
  });

  it("nests members under the organisation detail", () => {
    expect(queryKeys.organisations.members("acme")).toEqual([
      "organisations",
      "detail",
      "acme",
      "members",
    ]);
  });

  it("keeps billing per organisation", () => {
    expect(queryKeys.billing.subscription("acme")).toEqual(["billing", "subscription", "acme"]);
  });

  it("produces stable keys across calls", () => {
    expect(queryKeys.projects.list("acme")).toEqual(queryKeys.projects.list("acme"));
  });
});
