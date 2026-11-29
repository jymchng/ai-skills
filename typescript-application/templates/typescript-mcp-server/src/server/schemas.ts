import { z } from "zod";
import { NOTE_LIMITS, type Note } from "../domain/note";

/**
 * Wire schemas for the protocol layer. They are deliberately separate from the
 * domain `Note`: the domain type is what the application stores, these are what a
 * client may send and receive. Limits are shared through NOTE_LIMITS.
 */
export const NoteIdSchema = z.uuid();

export const NoteSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  tags: z.array(z.string()),
  updatedAt: z.iso.datetime(),
});

export const NoteSchema = NoteSummarySchema.extend({
  body: z.string(),
  createdAt: z.iso.datetime(),
});

export type NoteSummary = z.infer<typeof NoteSummarySchema>;
export type NoteView = z.infer<typeof NoteSchema>;

export const TagSchema = z
  .string()
  .min(1)
  .max(NOTE_LIMITS.tagMax)
  .describe("Lowercase letters, digits and hyphens, e.g. 'meeting-notes'.");

/** Explicit projection: only these fields ever leave the server. */
export function toSummary(note: Note): NoteSummary {
  return {
    id: note.id,
    title: note.title,
    tags: [...note.tags],
    updatedAt: note.updatedAt.toISOString(),
  };
}

export function toView(note: Note): NoteView {
  return { ...toSummary(note), body: note.body, createdAt: note.createdAt.toISOString() };
}
