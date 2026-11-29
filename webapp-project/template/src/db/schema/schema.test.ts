import { getTableColumns, getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { accounts, sessions, users, verifications } from "./auth";
import { subscriptionStatus, subscriptions } from "./billing";
import * as schema from "./index";
import { memberships, organisationRole, organisations } from "./organisations";
import { projects, projectStatus } from "./projects";

/**
 * The schema is the contract every query, migration and RLS policy is written
 * against, so these tests pin the parts the application actually depends on:
 * enum values, column names, nullability, defaults, primary keys and the
 * unique/index names the migration generator will emit.
 */

type AnyPgTable = Parameters<typeof getTableColumns>[0];

const columnNames = (table: AnyPgTable): string[] =>
  Object.values(getTableColumns(table)).map((column) => column.name);

const indexNames = (table: Parameters<typeof getTableConfig>[0]): unknown[] =>
  getTableConfig(table).indexes.map((index) => index.config.name);

const uniqueNames = (table: Parameters<typeof getTableConfig>[0]): unknown[] =>
  getTableConfig(table).uniqueConstraints.map((constraint) => constraint.name);

describe("enums", () => {
  it("defines organisation_role with the tenancy roles the UI offers", () => {
    expect(organisationRole.enumName).toBe("organisation_role");
    expect(organisationRole.enumValues).toEqual(["owner", "admin", "member"]);
  });

  it("defines project_status with the documented lifecycle", () => {
    expect(projectStatus.enumName).toBe("project_status");
    expect(projectStatus.enumValues).toEqual(["active", "archived", "completed"]);
  });

  it("defines subscription_status with every provider state we persist", () => {
    expect(subscriptionStatus.enumName).toBe("subscription_status");
    expect(subscriptionStatus.enumValues).toEqual([
      "active",
      "trialing",
      "past_due",
      "canceled",
      "incomplete",
      "unpaid",
    ]);
  });
});

describe("identity tables", () => {
  it("users", () => {
    expect(getTableName(users)).toBe("users");
    expect(columnNames(users)).toEqual([
      "id",
      "name",
      "email",
      "emailVerified",
      "image",
      "createdAt",
      "updatedAt",
    ]);
    expect(users.id.primary).toBe(true);
    expect(users.id.notNull).toBe(true);
    expect(users.name.notNull).toBe(true);
    expect(users.email.notNull).toBe(true);
    expect(users.emailVerified.notNull).toBe(true);
    expect(users.emailVerified.default).toBe(false);
    expect(users.image.notNull).toBe(false);
    expect(uniqueNames(users)).toContain("users_email_unique");
  });

  it("sessions", () => {
    expect(getTableName(sessions)).toBe("sessions");
    expect(columnNames(sessions)).toEqual([
      "id",
      "expiresAt",
      "token",
      "createdAt",
      "updatedAt",
      "ipAddress",
      "userAgent",
      "userId",
      // Written by the organisation plugin on workspace switch; the app
      // resolves the tenant from the URL, so it must stay nullable.
      "activeOrganizationId",
    ]);
    expect(sessions.id.primary).toBe(true);
    expect(sessions.token.notNull).toBe(true);
    expect(sessions.expiresAt.notNull).toBe(true);
    expect(sessions.userId.notNull).toBe(true);
    expect(sessions.activeOrganizationId.notNull).toBe(false);
    expect(uniqueNames(sessions)).toContain("sessions_token_unique");
    expect(indexNames(sessions)).toContain("sessions_user_id_idx");
  });

  it("accounts", () => {
    expect(getTableName(accounts)).toBe("accounts");
    expect(columnNames(accounts)).toEqual([
      "id",
      "accountId",
      "providerId",
      "userId",
      "accessToken",
      "refreshToken",
      "idToken",
      "accessTokenExpiresAt",
      "refreshTokenExpiresAt",
      "scope",
      "password",
      "createdAt",
      "updatedAt",
    ]);
    expect(accounts.id.primary).toBe(true);
    expect(accounts.providerId.notNull).toBe(true);
    expect(accounts.userId.notNull).toBe(true);
    expect(uniqueNames(accounts)).toContain("accounts_provider_id_account_id_unique");
    expect(indexNames(accounts)).toContain("accounts_user_id_idx");
  });

  it("verifications", () => {
    expect(getTableName(verifications)).toBe("verifications");
    expect(columnNames(verifications)).toEqual([
      "id",
      "identifier",
      "value",
      "expiresAt",
      "createdAt",
      "updatedAt",
    ]);
    expect(verifications.id.primary).toBe(true);
    expect(verifications.identifier.notNull).toBe(true);
    expect(verifications.value.notNull).toBe(true);
    expect(verifications.expiresAt.notNull).toBe(true);
  });
});

describe("tenancy tables", () => {
  it("organisations", () => {
    expect(getTableName(organisations)).toBe("organisations");
    expect(columnNames(organisations)).toEqual([
      "id",
      "name",
      "slug",
      "logo",
      "plan",
      "stripeCustomerId",
      // Opaque JSON the organisation plugin reads and replaces wholesale.
      "metadata",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ]);
    expect(organisations.id.primary).toBe(true);
    expect(organisations.metadata.notNull).toBe(false);
    expect(organisations.slug.notNull).toBe(true);
    expect(organisations.name.notNull).toBe(true);
    expect(organisations.plan.notNull).toBe(true);
    expect(organisations.plan.default).toBe("free");
    expect(organisations.deletedAt.notNull).toBe(false);
    expect(uniqueNames(organisations)).toEqual(
      expect.arrayContaining([
        "organisations_slug_unique",
        "organisations_stripe_customer_id_unique",
      ]),
    );
  });

  it("memberships", () => {
    expect(getTableName(memberships)).toBe("memberships");
    expect(columnNames(memberships)).toEqual([
      "id",
      "organisationId",
      "userId",
      "role",
      "createdAt",
      "updatedAt",
    ]);
    expect(memberships.id.primary).toBe(true);
    expect(memberships.organisationId.notNull).toBe(true);
    expect(memberships.userId.notNull).toBe(true);
    expect(memberships.role.notNull).toBe(true);
    expect(memberships.role.default).toBe("member");
    expect(uniqueNames(memberships)).toContain("memberships_organisation_id_user_id_unique");
    expect(indexNames(memberships)).toContain("memberships_user_id_idx");
  });
});

describe("project and billing tables", () => {
  it("projects", () => {
    expect(getTableName(projects)).toBe("projects");
    expect(columnNames(projects)).toEqual([
      "id",
      "organisationId",
      "name",
      "description",
      "status",
      "createdBy",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ]);
    expect(projects.id.primary).toBe(true);
    expect(projects.organisationId.notNull).toBe(true);
    expect(projects.name.notNull).toBe(true);
    expect(projects.status.notNull).toBe(true);
    expect(projects.status.default).toBe("active");
    expect(projects.description.notNull).toBe(false);
    expect(projects.deletedAt.notNull).toBe(false);
    expect(indexNames(projects)).toEqual(
      expect.arrayContaining([
        "projects_organisation_id_created_at_idx",
        "projects_organisation_id_status_idx",
      ]),
    );
  });

  it("subscriptions", () => {
    expect(getTableName(subscriptions)).toBe("subscriptions");
    expect(columnNames(subscriptions)).toEqual([
      "id",
      "organisationId",
      "stripeSubscriptionId",
      "stripePriceId",
      "status",
      "currentPeriodStart",
      "currentPeriodEnd",
      "cancelAtPeriodEnd",
      "createdAt",
      "updatedAt",
    ]);
    expect(subscriptions.id.primary).toBe(true);
    expect(subscriptions.organisationId.notNull).toBe(true);
    expect(subscriptions.status.notNull).toBe(true);
    expect(subscriptions.cancelAtPeriodEnd.notNull).toBe(true);
    expect(subscriptions.cancelAtPeriodEnd.default).toBe(false);
    expect(subscriptions.stripeSubscriptionId.notNull).toBe(false);
    expect(uniqueNames(subscriptions)).toEqual(
      expect.arrayContaining([
        "subscriptions_organisation_id_unique",
        "subscriptions_stripe_subscription_id_unique",
      ]),
    );
    expect(indexNames(subscriptions)).toContain("subscriptions_status_idx");
  });
});

describe("schema barrel", () => {
  it("re-exports every table the modules declare", () => {
    expect(schema.users).toBe(users);
    expect(schema.sessions).toBe(sessions);
    expect(schema.accounts).toBe(accounts);
    expect(schema.verifications).toBe(verifications);
    expect(schema.organisations).toBe(organisations);
    expect(schema.memberships).toBe(memberships);
    expect(schema.projects).toBe(projects);
    expect(schema.subscriptions).toBe(subscriptions);
  });

  it("re-exports the enums", () => {
    expect(schema.organisationRole).toBe(organisationRole);
    expect(schema.projectStatus).toBe(projectStatus);
    expect(schema.subscriptionStatus).toBe(subscriptionStatus);
  });
});
