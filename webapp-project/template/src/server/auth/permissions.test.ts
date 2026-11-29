import { describe, expect, it } from "vitest";

import {
  AuthorisationError,
  ORG_ACCESS_STATEMENTS,
  ORG_ROLE_GRANTS,
  PERMISSIONS,
  ROLE_RANK,
  ROLES,
  atLeast,
  can,
  canAny,
  canEvery,
  hasOrganisationAccess,
  permissionsOf,
  type Permission,
  type Role,
} from "./permissions";

/** A role the schema no longer (or does not yet) know about. */
function roleFrom(value: string): Role {
  return value as Role;
}

/** A permission string as it would arrive from a request payload. */
function permissionFrom(value: string): Permission {
  return value as Permission;
}

const MEMBER_PERMISSIONS = [
  "organisation:read",
  "member:read",
  "project:read",
  "project:create",
  "project:update",
  "apiKey:read",
] as const satisfies readonly Permission[];

const ADMIN_PERMISSIONS = [
  "organisation:read",
  "organisation:update",
  "member:read",
  "member:invite",
  "member:update",
  "member:remove",
  "invitation:read",
  "invitation:create",
  "invitation:cancel",
  "billing:read",
  "project:read",
  "project:create",
  "project:update",
  "project:delete",
  "apiKey:read",
  "apiKey:create",
  "apiKey:revoke",
  "audit:read",
] as const satisfies readonly Permission[];

/** Every declared statement, in declaration order. */
const DECLARED_PERMISSIONS: readonly Permission[] = Object.entries(ORG_ACCESS_STATEMENTS).flatMap(
  ([resource, actions]) => actions.map((action) => `${resource}:${action}` as Permission),
);

/** The actions `orgRole` is granted on `resource`. */
function grantedActions(role: Role, resource: string): readonly string[] {
  const grants: Record<string, readonly string[]> = ORG_ROLE_GRANTS[role];
  return grants[resource] ?? [];
}

describe("ROLES and ROLE_RANK", () => {
  it("lists every database role", () => {
    expect(ROLES).toEqual(["owner", "admin", "member"]);
  });

  it("ranks each role, highest privilege first", () => {
    expect(ROLE_RANK).toEqual({ owner: 3, admin: 2, member: 1 });
  });

  it("ranks every listed role", () => {
    for (const role of ROLES) {
      expect(ROLE_RANK[role]).toBeGreaterThan(0);
    }
  });

  it("orders ROLES by descending rank", () => {
    const ranks = ROLES.map((role) => ROLE_RANK[role]);
    expect(ranks).toEqual([...ranks].sort((left, right) => right - left));
  });

  it("gives every role a distinct rank", () => {
    const ranks = ROLES.map((role) => ROLE_RANK[role]);
    expect(new Set(ranks).size).toBe(ROLES.length);
  });
});

describe("the permission matrix", () => {
  it("flattens every statement into PERMISSIONS, in declaration order", () => {
    expect(PERMISSIONS).toEqual(DECLARED_PERMISSIONS);
  });

  it("lists 21 permissions without duplicates", () => {
    expect(PERMISSIONS).toHaveLength(21);
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it("only grants actions the statements declare", () => {
    for (const role of ROLES) {
      for (const statement of PERMISSIONS) {
        const [resource, action] = statement.split(":");
        if (!can(role, statement)) continue;
        expect(ORG_ACCESS_STATEMENTS[resource as keyof typeof ORG_ACCESS_STATEMENTS]).toContain(
          action,
        );
      }
    }
  });

  it("has a grant block for every role and nothing else", () => {
    expect(Object.keys(ORG_ROLE_GRANTS).sort()).toEqual([...ROLES].sort());
  });

  it("grants admins a superset of what members get", () => {
    for (const permission of PERMISSIONS) {
      if (can("member", permission)) {
        expect(can("admin", permission)).toBe(true);
      }
    }
  });

  it("grants owners a superset of what admins get", () => {
    for (const permission of PERMISSIONS) {
      if (can("admin", permission)) {
        expect(can("owner", permission)).toBe(true);
      }
    }
  });
});

describe("permissionsOf", () => {
  it("gives owners every permission", () => {
    expect(permissionsOf("owner")).toEqual([...PERMISSIONS]);
  });

  it("gives admins everything except transfer, deletion and billing management", () => {
    expect(permissionsOf("admin")).toEqual([...ADMIN_PERMISSIONS]);
  });

  it("gives members read access plus projects they can write", () => {
    expect(permissionsOf("member")).toEqual([...MEMBER_PERMISSIONS]);
  });

  it("returns a fresh copy so callers cannot corrupt the matrix", () => {
    const first = permissionsOf("member") as Permission[];
    first.push("organisation:delete");

    expect(permissionsOf("member")).toEqual([...MEMBER_PERMISSIONS]);
  });

  it("returns an empty list for a role the schema does not know", () => {
    expect(permissionsOf(roleFrom("guest"))).toEqual([]);
  });
});

describe("can", () => {
  it("answers from the role's grant block", () => {
    for (const role of ROLES) {
      for (const permission of PERMISSIONS) {
        const [resource, action] = permission.split(":") as [string, string];
        expect(can(role, permission)).toBe(grantedActions(role, resource).includes(action));
      }
    }
  });

  it("lets owners transfer and delete an organisation", () => {
    expect(can("owner", "organisation:transfer")).toBe(true);
    expect(can("owner", "organisation:delete")).toBe(true);
  });

  it("stops admins from transferring or deleting an organisation", () => {
    expect(can("admin", "organisation:update")).toBe(true);
    expect(can("admin", "organisation:transfer")).toBe(false);
    expect(can("admin", "organisation:delete")).toBe(false);
  });

  it("stops admins from managing billing", () => {
    expect(can("admin", "billing:read")).toBe(true);
    expect(can("admin", "billing:manage")).toBe(false);
  });

  it("keeps members out of invitations, billing and audit logs", () => {
    expect(can("member", "invitation:create")).toBe(false);
    expect(can("member", "billing:read")).toBe(false);
    expect(can("member", "audit:read")).toBe(false);
  });

  it("lets members read their organisation but not administer it", () => {
    expect(can("member", "organisation:read")).toBe(true);
    expect(can("member", "organisation:update")).toBe(false);
    expect(can("member", "member:invite")).toBe(false);
  });

  it("refuses when there is no role at all", () => {
    expect(can(null, "organisation:read")).toBe(false);
    expect(can(undefined, "project:read")).toBe(false);
  });

  it("refuses a role the schema does not know", () => {
    expect(can(roleFrom("guest"), "organisation:read")).toBe(false);
  });

  it("refuses a permission nobody grants", () => {
    expect(can("owner", permissionFrom("organisation:archive"))).toBe(false);
  });
});

describe("canAny", () => {
  it("accepts when the role holds at least one permission", () => {
    expect(canAny("member", ["billing:manage", "project:update"])).toBe(true);
  });

  it("refuses when the role holds none of them", () => {
    expect(canAny("member", ["billing:manage", "audit:read"])).toBe(false);
    expect(canAny("admin", ["organisation:transfer", "billing:manage"])).toBe(false);
  });

  it("refuses an empty request", () => {
    expect(canAny("owner", [])).toBe(false);
  });

  it("refuses callers without a role", () => {
    expect(canAny(null, ["organisation:read"])).toBe(false);
    expect(canAny(roleFrom("guest"), ["organisation:read"])).toBe(false);
  });
});

describe("canEvery", () => {
  it("accepts when the role holds all of them", () => {
    expect(canEvery("owner", ["organisation:transfer", "billing:manage"])).toBe(true);
  });

  it("refuses as soon as one permission is missing", () => {
    expect(canEvery("admin", ["organisation:read", "organisation:delete"])).toBe(false);
    expect(canEvery("member", ["project:update", "project:delete"])).toBe(false);
  });

  it("refuses callers without a role", () => {
    expect(canEvery(null, ["organisation:read"])).toBe(false);
    expect(canEvery(roleFrom("guest"), ["organisation:read"])).toBe(false);
  });

  it("treats an empty request as vacuously satisfied for a real role", () => {
    expect(canEvery("member", [])).toBe(true);
    expect(canEvery(null, [])).toBe(true);
  });
});

describe("atLeast", () => {
  it("compares ranks", () => {
    expect(atLeast("owner", "admin")).toBe(true);
    expect(atLeast("admin", "member")).toBe(true);
    expect(atLeast("member", "member")).toBe(true);
  });

  it("refuses a lower rank", () => {
    expect(atLeast("member", "admin")).toBe(false);
    expect(atLeast("admin", "owner")).toBe(false);
  });

  it("refuses callers without a role", () => {
    expect(atLeast(null, "member")).toBe(false);
    expect(atLeast(undefined, "member")).toBe(false);
    expect(atLeast(roleFrom("guest"), "member")).toBe(false);
  });
});

describe("hasOrganisationAccess", () => {
  it("accepts a membership of the organisation being requested", () => {
    expect(hasOrganisationAccess({ organisationId: "org-1", role: "member" }, "org-1")).toBe(true);
  });

  it("accepts every role, because every role is a member", () => {
    for (const role of ROLES) {
      expect(hasOrganisationAccess({ organisationId: "org-1", role }, "org-1")).toBe(true);
    }
  });

  it("refuses a membership of a different organisation", () => {
    expect(hasOrganisationAccess({ organisationId: "org-1", role: "owner" }, "org-2")).toBe(false);
  });

  it("refuses when there is no membership", () => {
    expect(hasOrganisationAccess(null, "org-1")).toBe(false);
    expect(hasOrganisationAccess(undefined, "org-1")).toBe(false);
  });

  it("refuses a membership whose role the schema does not know", () => {
    expect(
      hasOrganisationAccess({ organisationId: "org-1", role: roleFrom("guest") }, "org-1"),
    ).toBe(false);
  });
});

describe("AuthorisationError", () => {
  it("defaults to a 403 FORBIDDEN refusal", () => {
    const error = new AuthorisationError("You cannot do that.");

    expect(error.message).toBe("You cannot do that.");
    expect(error.status).toBe(403);
    expect(error.code).toBe("FORBIDDEN");
  });

  it("names itself so logs and API handlers can recognise it", () => {
    const error = new AuthorisationError("Nope.");

    expect(error.name).toBe("AuthorisationError");
    expect(error).toBeInstanceOf(Error);
  });

  it("keeps an explicit status and code", () => {
    const error = new AuthorisationError("Sign in first.", {
      status: 401,
      code: "UNAUTHENTICATED",
    });

    expect(error.status).toBe(401);
    expect(error.code).toBe("UNAUTHENTICATED");
  });

  it("keeps the underlying cause", () => {
    const cause = new Error("permission row missing");
    const error = new AuthorisationError("Nope.", {
      cause,
      code: "ROLE_ESCALATION",
    });

    expect(error.cause).toBe(cause);
    expect(error.code).toBe("ROLE_ESCALATION");
  });

  it("has no cause unless one is given", () => {
    expect(new AuthorisationError("Nope.").cause).toBeUndefined();
  });
});
