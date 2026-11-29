import { describe, expect, it } from "vitest";

import {
  AuthorisationError,
  MEMBER_ROLES,
  type MemberRole,
  ORG_ACCESS_STATEMENTS,
  ORG_ROLE_GRANTS,
  PERMISSIONS,
  ROLE_RANK,
  assertAnyPermission,
  assertCanAssignRole,
  assertCanManageRole,
  assertMinimumRole,
  assertOrganisationAccess,
  assertPermission,
  canAssignRole,
  canManageRole,
  hasEveryPermission,
  hasOrganisationAccess,
  hasPermission,
  isAuthorisationError,
  isMemberRole,
  isPermission,
  permissionsForRole,
  roleSatisfies,
  toMemberRole,
} from "./authorisation";

const { owner: ownerGrant } = ORG_ROLE_GRANTS;

function grantPermissions(): string[] {
  return Object.entries(ownerGrant).flatMap(([resource, actions]) =>
    (actions as readonly string[]).map((action) => `${resource}:${action}`),
  );
}

describe("role vocabulary", () => {
  it("lists the three member roles exactly once each", () => {
    expect(MEMBER_ROLES).toEqual(["owner", "admin", "member"]);
    expect(new Set(MEMBER_ROLES).size).toBe(MEMBER_ROLES.length);
  });

  it("ranks every member role, with owner highest", () => {
    expect(Object.keys(ROLE_RANK).sort()).toEqual([...MEMBER_ROLES].sort());
    expect(ROLE_RANK.owner).toBeGreaterThan(ROLE_RANK.admin);
    expect(ROLE_RANK.admin).toBeGreaterThan(ROLE_RANK.member);
  });
});

describe("permission catalogue", () => {
  it("derives a unique `resource:action` permission for every statement", () => {
    expect(PERMISSIONS.length).toBeGreaterThan(0);
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
    for (const permission of PERMISSIONS) {
      expect(permission).toMatch(/^[A-Za-z]+:[A-Za-z]+$/);
    }
  });

  it("builds permissions from the access statements", () => {
    const derived = Object.entries(ORG_ACCESS_STATEMENTS).flatMap(([resource, actions]) =>
      (actions as readonly string[]).map((action) => `${resource}:${action}`),
    );
    expect([...PERMISSIONS].sort()).toEqual(derived.sort());
  });

  it("grants the owner every permission in the system", () => {
    expect(grantPermissions().sort()).toEqual([...PERMISSIONS].sort());
  });

  it("grants each role only permissions that exist in the catalogue", () => {
    for (const grants of Object.values(ORG_ROLE_GRANTS)) {
      for (const [resource, actions] of Object.entries(grants)) {
        for (const action of actions as readonly string[]) {
          expect(PERMISSIONS).toContain(`${resource}:${action}`);
        }
      }
    }
  });
});

describe(isMemberRole.name, () => {
  it("accepts every declared role", () => {
    for (const role of MEMBER_ROLES) {
      expect(isMemberRole(role)).toBe(true);
    }
  });

  it.each([[""], ["OWNER"], ["guest"], [null], [undefined], [1], [{}]])("rejects %o", (value) => {
    expect(isMemberRole(value)).toBe(false);
  });
});

describe(isPermission.name, () => {
  it("accepts catalogue entries and rejects anything else", () => {
    expect(isPermission(PERMISSIONS[0])).toBe(true);
    expect(isPermission("organisation:fly")).toBe(false);
    expect(isPermission("organisation:")).toBe(false);
    expect(isPermission(null)).toBe(false);
    expect(isPermission(42)).toBe(false);
  });
});

describe(hasPermission.name, () => {
  it.each(MEMBER_ROLES)("never throws and returns a boolean for %s", (role) => {
    for (const permission of PERMISSIONS) {
      expect(typeof hasPermission(role, permission)).toBe("boolean");
    }
  });

  it("lets the owner do anything", () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission("owner", permission)).toBe(true);
    }
  });

  it("denies destructive organisation actions to plain members", () => {
    expect(hasPermission("member", "organisation:read")).toBe(true);
    expect(hasPermission("member", "organisation:delete")).toBe(false);
    expect(hasPermission("member", "organisation:transfer")).toBe(false);
  });

  it("denies everything without a role", () => {
    expect(hasPermission(null, "organisation:read")).toBe(false);
    expect(hasPermission(undefined, "organisation:read")).toBe(false);
    expect(hasPermission("guest" as never, "organisation:read")).toBe(false);
  });
});

describe(hasEveryPermission.name, () => {
  it("treats an empty requirement as satisfied", () => {
    expect(hasEveryPermission("member", [])).toBe(true);
    expect(hasEveryPermission(null, [])).toBe(true);
  });

  it("agrees with hasPermission for a single entry", () => {
    for (const role of MEMBER_ROLES) {
      for (const permission of PERMISSIONS) {
        expect(hasEveryPermission(role, [permission])).toBe(hasPermission(role, permission));
      }
    }
  });

  it("is false as soon as one requirement is missing", () => {
    expect(hasEveryPermission("member", ["organisation:read", "organisation:delete"])).toBe(false);
    expect(hasEveryPermission("owner", PERMISSIONS)).toBe(true);
  });
});

describe(roleSatisfies.name, () => {
  it("is reflexive for every role", () => {
    for (const role of MEMBER_ROLES) {
      expect(roleSatisfies(role, role)).toBe(true);
    }
  });

  it("follows the rank ordering", () => {
    expect(roleSatisfies("owner", "admin")).toBe(true);
    expect(roleSatisfies("owner", "member")).toBe(true);
    expect(roleSatisfies("admin", "member")).toBe(true);
    expect(roleSatisfies("admin", "owner")).toBe(false);
    expect(roleSatisfies("member", "admin")).toBe(false);
  });

  it("is false when the actor has no role", () => {
    expect(roleSatisfies(null, "member")).toBe(false);
    expect(roleSatisfies(undefined, "member")).toBe(false);
  });
});

describe(assertPermission.name, () => {
  it("passes for a granted permission", () => {
    expect(() => assertPermission("owner", "organisation:delete")).not.toThrow();
  });

  it("rejects a missing permission with a 403 AuthorisationError", () => {
    let caught: unknown;
    try {
      assertPermission("member", "organisation:delete");
    } catch (error) {
      caught = error;
    }
    expect(isAuthorisationError(caught)).toBe(true);
    const authorisationError = caught as AuthorisationError;
    expect(authorisationError.status).toBe(403);
    expect(authorisationError.message).toMatch(/lacks/i);
  });

  it("rejects an anonymous caller", () => {
    let caught: unknown;
    try {
      assertPermission(null, "organisation:read");
    } catch (error) {
      caught = error;
    }
    expect(isAuthorisationError(caught)).toBe(true);
    expect((caught as AuthorisationError).message).toMatch(/authentication/i);
  });
});

describe(assertAnyPermission.name, () => {
  it("passes when at least one permission is held", () => {
    expect(() =>
      assertAnyPermission("member", ["organisation:delete", "organisation:read"]),
    ).not.toThrow();
  });

  it("rejects a role holding none of the permissions", () => {
    expect(() =>
      assertAnyPermission("member", ["organisation:delete", "organisation:transfer"]),
    ).toThrow(AuthorisationError);
  });

  it("rejects an anonymous caller", () => {
    expect(() => assertAnyPermission(null, ["organisation:read"])).toThrow(AuthorisationError);
  });
});

describe(assertMinimumRole.name, () => {
  it("passes when the role meets the minimum", () => {
    expect(() => assertMinimumRole("owner", "admin")).not.toThrow();
    expect(() => assertMinimumRole("member", "member")).not.toThrow();
  });

  it("rejects an insufficient role", () => {
    expect(() => assertMinimumRole("member", "admin")).toThrow(AuthorisationError);
  });

  it("rejects an anonymous caller", () => {
    let caught: unknown;
    try {
      assertMinimumRole(undefined, "member");
    } catch (error) {
      caught = error;
    }
    expect(isAuthorisationError(caught)).toBe(true);
    expect((caught as AuthorisationError).message).toMatch(/authentication/i);
  });
});

describe(AuthorisationError.name, () => {
  it("defaults to 403 / FORBIDDEN and identifies itself", () => {
    const error = new AuthorisationError("nope");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("AuthorisationError");
    expect(error.status).toBe(403);
    expect(error.code).toBe("FORBIDDEN");
    expect(error.message).toBe("nope");
    expect(isAuthorisationError(error)).toBe(true);
  });

  it("honours an explicit status", () => {
    const error = new AuthorisationError("who are you?", { status: 401 });
    expect(error.status).toBe(401);
    expect(error.code).toBe("FORBIDDEN");
  });

  it("chains the cause when one is supplied", () => {
    const cause = new Error("root cause");
    const error = new AuthorisationError("wrapped", { cause });
    expect(error.cause).toBe(cause);
    expect(new AuthorisationError("plain").cause).toBeUndefined();
  });

  it("does not consider plain errors authorisation errors", () => {
    expect(isAuthorisationError(new Error("boom"))).toBe(false);
    expect(isAuthorisationError("boom")).toBe(false);
    expect(isAuthorisationError(null)).toBe(false);
  });
});

describe(hasOrganisationAccess.name, () => {
  const membership = { organisationId: "org_1", role: "owner" } as const;

  it("accepts a membership of the same tenant", () => {
    expect(hasOrganisationAccess(membership, "org_1")).toBe(true);
  });

  it("rejects a membership of another tenant", () => {
    expect(hasOrganisationAccess(membership, "org_2")).toBe(false);
  });

  it("rejects a caller with no membership", () => {
    expect(hasOrganisationAccess(null, "org_1")).toBe(false);
    expect(hasOrganisationAccess(undefined, "org_1")).toBe(false);
  });
});

describe(toMemberRole.name, () => {
  it.each(MEMBER_ROLES)("keeps the declared role %s", (role) => {
    expect(toMemberRole(role)).toBe(role);
  });

  it.each([[null], [undefined], ["guest"], [""], [7], [{}]])(
    "falls back to the least-privileged role for %o",
    (value) => {
      expect(toMemberRole(value)).toBe("member");
    },
  );
});

describe(permissionsForRole.name, () => {
  it("returns every permission for the owner", () => {
    expect(permissionsForRole("owner")).toHaveLength(PERMISSIONS.length);
  });

  it("orders the roles by breadth of access", () => {
    const owner = permissionsForRole("owner");
    const admin = permissionsForRole("admin");
    const member = permissionsForRole("member");
    expect(owner.length).toBeGreaterThan(admin.length);
    expect(admin.length).toBeGreaterThan(member.length);
    expect(member.length).toBeGreaterThan(0);
  });

  it("only ever returns catalogue permissions that the role actually holds", () => {
    for (const role of MEMBER_ROLES) {
      for (const permission of permissionsForRole(role)) {
        expect(isPermission(permission)).toBe(true);
        expect(hasPermission(role, permission)).toBe(true);
      }
    }
  });

  it("returns nothing for an unknown or missing role", () => {
    expect(permissionsForRole(null as never)).toEqual([]);
    expect(permissionsForRole(undefined as never)).toEqual([]);
    expect(permissionsForRole("guest" as never)).toEqual([]);
  });
});

describe("rank-based management helpers", () => {
  const pairs = MEMBER_ROLES.flatMap((actor) =>
    MEMBER_ROLES.map((target): [MemberRole, MemberRole] => [actor, target]),
  );

  it("lets a role manage only strictly lower ranks", () => {
    for (const [actor, target] of pairs) {
      const expected = ROLE_RANK[actor] > ROLE_RANK[target];
      expect(canManageRole(actor, target)).toBe(expected);
      expect(canAssignRole(actor, target)).toBe(expected);
    }
  });

  it("never lets an anonymous caller manage or assign", () => {
    expect(canManageRole(null, "member")).toBe(false);
    expect(canManageRole(undefined, "member")).toBe(false);
    expect(canAssignRole(null, "member")).toBe(false);
  });

  it("rejects an unknown actor role", () => {
    expect(canManageRole("guest" as never, "member")).toBe(false);
    expect(canAssignRole("guest" as never, "member")).toBe(false);
  });

  it("ranks an unknown target role as a plain member when managing", () => {
    expect(canManageRole("owner", "guest" as never)).toBe(true);
    expect(canManageRole("member", "guest" as never)).toBe(false);
  });

  it("refuses to assign a role that does not exist", () => {
    expect(canAssignRole("owner", "guest" as never)).toBe(false);
  });
});

describe("rank-based assertions", () => {
  it("passes for a strictly higher rank", () => {
    expect(() => assertCanManageRole("owner", "admin")).not.toThrow();
    expect(() => assertCanAssignRole("admin", "member")).not.toThrow();
  });

  it("refuses equal or higher ranks with a role-escalation error", () => {
    for (const [actor, target] of [
      ["admin", "admin"],
      ["admin", "owner"],
      ["member", "member"],
    ] as const) {
      let caught: unknown;
      try {
        assertCanManageRole(actor, target);
      } catch (error) {
        caught = error;
      }
      expect(isAuthorisationError(caught)).toBe(true);
      expect((caught as AuthorisationError).code).toBe("ROLE_ESCALATION");
      expect((caught as AuthorisationError).status).toBe(403);
    }

    let assignment: unknown;
    try {
      assertCanAssignRole("owner", "owner");
    } catch (error) {
      assignment = error;
    }
    expect((assignment as AuthorisationError).code).toBe("ROLE_ESCALATION");
  });

  it("refuses an anonymous caller", () => {
    expect(() => assertCanManageRole(null, "member")).toThrow(AuthorisationError);
    expect(() => assertCanAssignRole(undefined, "member")).toThrow(AuthorisationError);
  });
});

describe(assertOrganisationAccess.name, () => {
  const membership = { organisationId: "org_1", role: "owner" } as const;

  it("passes for a membership of the requested tenant", () => {
    expect(() => assertOrganisationAccess(membership, "org_1")).not.toThrow();
  });

  it("refuses a membership of another tenant", () => {
    expect(() => assertOrganisationAccess(membership, "org_2")).toThrow(AuthorisationError);
  });

  it("refuses a caller without a membership", () => {
    expect(() => assertOrganisationAccess(null, "org_1")).toThrow(AuthorisationError);
    expect(() => assertOrganisationAccess(undefined, "org_1")).toThrow(AuthorisationError);
  });
});
