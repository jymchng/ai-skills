import packageJson from "../../package.json" with { type: "json" };
import { createNoteService, type NoteService } from "../application/note-service";
import type { Note } from "../domain/note";
import type { Clock, NoteRepository } from "../domain/ports";
import { createInMemoryNoteRepository } from "../infrastructure/in-memory-note-repository";
import type { Logger } from "../observability/logger";

export interface ServerInfo {
  readonly name: string;
  readonly version: string;
}

/** Everything the protocol layer needs, composed once and passed down explicitly. */
export interface AppDependencies {
  readonly noteService: NoteService;
  readonly logger: Logger;
  readonly info: ServerInfo;
  readonly startedAt: Date;
  readonly clock: Clock;
}

export interface DependencyOverrides {
  readonly repository?: NoteRepository;
  readonly clock?: Clock;
  readonly seed?: boolean;
}

const SEED_DATE = new Date("2026-01-01T00:00:00.000Z");

/** Two fixed notes so a fresh server answers something useful in an inspector. */
const SEED_NOTES: readonly Note[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    title: "Welcome",
    body: "This note ships with the template. Search for it with the search_notes tool.",
    tags: ["demo"],
    createdAt: SEED_DATE,
    updatedAt: SEED_DATE,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    title: "Where the code lives",
    body: "Protocol code is under src/server; business rules are under src/domain and src/application.",
    tags: ["demo", "architecture"],
    createdAt: SEED_DATE,
    updatedAt: SEED_DATE,
  },
];

export function createDependencies(
  logger: Logger,
  overrides: DependencyOverrides = {},
): AppDependencies {
  const clock = overrides.clock ?? { now: () => new Date() };
  const repository =
    overrides.repository ??
    createInMemoryNoteRepository(overrides.seed === false ? [] : SEED_NOTES);
  return {
    noteService: createNoteService({ repository, clock }),
    logger,
    info: { name: packageJson.name, version: packageJson.version },
    startedAt: clock.now(),
    clock,
  };
}
