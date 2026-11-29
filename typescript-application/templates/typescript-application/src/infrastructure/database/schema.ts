import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { ProjectId } from "../../modules/projects/types";

/**
 * Tables. `drizzle-kit generate` diffs this file against the committed migrations.
 *
 * Invariants that matter are enforced here, in the database, as well as in the service:
 * a second writer (a script, another service, a manual fix) cannot create a project with
 * a blank or duplicate name.
 *
 * Timestamps use millisecond precision (`timestamp(3)`). A JavaScript `Date` carries
 * milliseconds, so a keyset cursor built from a row's `created_at` compares exactly equal
 * to the stored value. With PostgreSQL's default microsecond precision the cursor would
 * round down and a pagination boundary could skip or repeat rows.
 */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").$type<ProjectId>().primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("projects_name_unique").on(table.name),
    // Serves the keyset ordering of the list endpoint (ORDER BY created_at DESC, id DESC)
    // as a backward index scan; an ascending index is the one whose reverse matches it.
    index("projects_created_at_id_idx").on(table.createdAt, table.id),
    check("projects_name_not_blank", sql`char_length(btrim(${table.name})) > 0`),
    check("projects_name_max_length", sql`char_length(${table.name}) <= 100`),
  ],
);

export type ProjectRow = typeof projects.$inferSelect;
export type NewProjectRow = typeof projects.$inferInsert;
