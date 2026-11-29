import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import * as relationsModule from "./relations";
import { accounts, sessions, users } from "./schema/auth";
import { subscriptions } from "./schema/billing";
import { memberships, organisations } from "./schema/organisations";
import { projects } from "./schema/projects";

/**
 * Relations are what make `db.query.users.findMany({ with: { memberships: true } })`
 * work, so each builder is resolved here and checked against the table it is
 * supposed to point at. Drizzle resolves the callbacks lazily (that is how
 * circular relations are possible), so the assertions drive the callback with
 * inert helpers instead of opening a connection.
 */

type RelationEntry = {
  table: unknown;
  config: (helpers: unknown) => unknown;
};

type Target = { kind: "one" | "many"; table: string };

const sink: unknown = new Proxy(function () {}, {
  get: (_target, property) => (property === Symbol.toPrimitive ? () => "" : sink),
  apply: () => sink,
});

function resolveTargets(entry: RelationEntry): { source: string; targets: Target[] } {
  const targets: Target[] = [];
  entry.config({
    one: (table: unknown) => {
      targets.push({ kind: "one", table: getTableName(table as never) });
      return sink;
    },
    many: (table: unknown) => {
      targets.push({ kind: "many", table: getTableName(table as never) });
      return sink;
    },
  });
  return { source: getTableName(entry.table as never), targets };
}

const asEntry = (value: unknown): RelationEntry => value as RelationEntry;

describe("relations", () => {
  it("exports one builder per table that participates in the graph", () => {
    expect(Object.keys(relationsModule).sort()).toEqual([
      "accountsRelations",
      "membershipsRelations",
      "organisationsRelations",
      "projectsRelations",
      "sessionsRelations",
      "subscriptionsRelations",
      "usersRelations",
    ]);
  });

  it("usersRelations resolves from users to its sessions, accounts, memberships and projects", () => {
    const resolved = resolveTargets(asEntry(relationsModule.usersRelations));
    expect(resolved.source).toBe("users");
    expect(resolved.targets).toEqual([
      { kind: "many", table: "sessions" },
      { kind: "many", table: "accounts" },
      { kind: "many", table: "memberships" },
      { kind: "many", table: "projects" },
    ]);
  });

  it("sessionsRelations resolves to the owning user", () => {
    const resolved = resolveTargets(asEntry(relationsModule.sessionsRelations));
    expect(resolved.source).toBe("sessions");
    expect(resolved.targets).toEqual([{ kind: "one", table: "users" }]);
  });

  it("accountsRelations resolves to the owning user", () => {
    const resolved = resolveTargets(asEntry(relationsModule.accountsRelations));
    expect(resolved.source).toBe("accounts");
    expect(resolved.targets).toEqual([{ kind: "one", table: "users" }]);
  });

  it("organisationsRelations resolves to members, projects and the subscription", () => {
    const resolved = resolveTargets(asEntry(relationsModule.organisationsRelations));
    expect(resolved.source).toBe("organisations");
    expect(resolved.targets).toEqual([
      { kind: "many", table: "memberships" },
      { kind: "many", table: "projects" },
      { kind: "one", table: "subscriptions" },
    ]);
  });

  it("membershipsRelations resolves to both sides of the join", () => {
    const resolved = resolveTargets(asEntry(relationsModule.membershipsRelations));
    expect(resolved.source).toBe("memberships");
    expect(resolved.targets).toEqual([
      { kind: "one", table: "organisations" },
      { kind: "one", table: "users" },
    ]);
  });

  it("subscriptionsRelations resolves to the paying organisation", () => {
    const resolved = resolveTargets(asEntry(relationsModule.subscriptionsRelations));
    expect(resolved.source).toBe("subscriptions");
    expect(resolved.targets).toEqual([{ kind: "one", table: "organisations" }]);
  });

  it("projectsRelations resolves to the owning organisation and creator", () => {
    const resolved = resolveTargets(asEntry(relationsModule.projectsRelations));
    expect(resolved.source).toBe("projects");
    expect(resolved.targets).toEqual([
      { kind: "one", table: "organisations" },
      { kind: "one", table: "users" },
    ]);
  });

  it("anchors every builder to the table instance the schema exports", () => {
    expect(asEntry(relationsModule.usersRelations).table).toBe(users);
    expect(asEntry(relationsModule.sessionsRelations).table).toBe(sessions);
    expect(asEntry(relationsModule.accountsRelations).table).toBe(accounts);
    expect(asEntry(relationsModule.organisationsRelations).table).toBe(organisations);
    expect(asEntry(relationsModule.membershipsRelations).table).toBe(memberships);
    expect(asEntry(relationsModule.projectsRelations).table).toBe(projects);
    expect(asEntry(relationsModule.subscriptionsRelations).table).toBe(subscriptions);
  });
});
