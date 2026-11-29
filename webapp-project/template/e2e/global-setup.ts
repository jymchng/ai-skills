import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { FullConfig } from "@playwright/test";

import { STATE_PATH, createSql } from "./helpers";

/**
 * Prepares the accounts every journey reuses.
 *
 * WHY the API and not the UI: signing up through the browser once per spec would
 * hit Better Auth's own rate limit (`/sign-up/email`, 3 per minute, see
 * `src/server/auth/index.ts`). One sign-up here sets the session cookie, and the
 * resulting storage state is given to every authenticated test.
 *
 * WHY the second organisation is inserted with raw SQL: the isolation journey
 * needs a tenant the signed-in user does *not* belong to, and creating it through
 * the product would mean a second account - another sign-up, another rate-limit
 * hit, for a row whose only job is to exist.
 */
export default async function globalSetup(config: FullConfig) {
  const runId = `${Date.now()}`;
  const password = "correct-horse-battery-staple";
  const ownerEmail = `e2e-owner-${runId}@example.test`;
  const otherEmail = `e2e-other-${runId}@example.test`;
  const orgSlug = `e2e-${runId}`;
  const otherOrgSlug = `e2e-other-${runId}`;

  const baseURL = config.projects[0]?.use.baseURL ?? "http://127.0.0.1:3000";

  const signUpResponse = await fetch(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL },
    body: JSON.stringify({ name: "E2E Owner", email: ownerEmail, password }),
  });

  if (!signUpResponse.ok) {
    throw new Error(
      `Signing up the end-to-end owner failed: ${signUpResponse.status} ${await signUpResponse.text()}`,
    );
  }

  // The sign-up response carries the session cookie (autoSignIn is enabled), so
  // the owner's authenticated state is captured from it directly.
  const cookies = signUpResponse.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .filter((pair) => pair.length > 0);
  if (cookies.length === 0) {
    throw new Error(
      "Sign-up succeeded but returned no session cookie; the journeys cannot be authenticated.",
    );
  }

  const host = new URL(baseURL).hostname;
  const storageState = {
    cookies: cookies.map((pair) => {
      const [name = "", value = ""] = pair.split("=");
      return {
        name,
        value,
        domain: host,
        path: "/",
        expires: -1,
        httpOnly: true,
        secure: baseURL.startsWith("https"),
        sameSite: "Lax" as const,
      };
    }),
    origins: [] as { origin: string; localStorage: { name: string; value: string }[] }[],
  };

  const sql = createSql();

  try {
    const [owner] = await sql<{ id: string }[]>`select id from users where email = ${ownerEmail}`;
    if (!owner) {
      throw new Error("The end-to-end owner row was not created by Better Auth.");
    }

    const [other] = await sql<{ id: string }[]>`
      insert into users (id, name, email, email_verified)
      values (${crypto.randomUUID()}, 'Other Tenant Owner', ${otherEmail}, true)
      returning id
    `;
    if (!other) {
      throw new Error("Inserting the second tenant's owner failed.");
    }

    const [organisation] = await sql<{ id: string }[]>`
      insert into organisations (name, slug) values ('E2E Workspace', ${orgSlug}) returning id
    `;
    const [otherOrganisation] = await sql<{ id: string }[]>`
      insert into organisations (name, slug) values ('Other Workspace', ${otherOrgSlug}) returning id
    `;
    if (!organisation || !otherOrganisation) {
      throw new Error("Inserting the end-to-end organisations failed.");
    }

    await sql`
      insert into memberships (organisation_id, user_id, role)
      values (${organisation.id}, ${owner.id}, 'owner')
    `;
    await sql`
      insert into memberships (organisation_id, user_id, role)
      values (${otherOrganisation.id}, ${other.id}, 'owner')
    `;
  } finally {
    await sql.end({ timeout: 5 });
  }

  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(
    STATE_PATH,
    JSON.stringify(
      {
        runId,
        password,
        ownerEmail,
        otherEmail,
        orgSlug,
        otherOrgSlug,
        projectId: null,
      },
      null,
      2,
    ),
  );
  writeFileSync(
    STATE_PATH.replace(/state\.json$/, "owner.json"),
    JSON.stringify(storageState, null, 2),
  );
}
