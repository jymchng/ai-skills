import { InvalidNoteError } from "./errors";

/**
 * Limits live in the domain so the protocol schemas and the invariants below
 * cannot drift apart: the tool schemas import these constants.
 */
export const NOTE_LIMITS = {
  titleMax: 120,
  bodyMax: 10_000,
  tagMax: 32,
  tagsMax: 10,
  searchTextMax: 200,
  pageSizeMax: 50,
  pageSizeDefault: 10,
} as const;

const TAG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export interface Note {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewNote {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
}

/** Applies the domain invariants and returns the normalised input. */
export function normaliseNewNote(input: NewNote): NewNote {
  const title = input.title.trim();
  if (title.length === 0) throw new InvalidNoteError("A note needs a non-empty title.");
  if (title.length > NOTE_LIMITS.titleMax) {
    throw new InvalidNoteError(`Titles are limited to ${NOTE_LIMITS.titleMax} characters.`);
  }
  if (input.body.length > NOTE_LIMITS.bodyMax) {
    throw new InvalidNoteError(`Bodies are limited to ${NOTE_LIMITS.bodyMax} characters.`);
  }
  if (input.tags.length > NOTE_LIMITS.tagsMax) {
    throw new InvalidNoteError(`A note carries at most ${NOTE_LIMITS.tagsMax} tags.`);
  }
  const tags = [...new Set(input.tags.map((tag) => tag.trim().toLowerCase()))];
  for (const tag of tags) {
    if (tag.length > NOTE_LIMITS.tagMax || !TAG_PATTERN.test(tag)) {
      throw new InvalidNoteError(
        `Tag "${tag}" is invalid: use lowercase letters, digits and hyphens, up to ${NOTE_LIMITS.tagMax} characters.`,
      );
    }
  }
  return { title, body: input.body, tags };
}
