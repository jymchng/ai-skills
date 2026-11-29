import { z } from "zod";

export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;

export const CreateNoteSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().max(2_000).default(""),
});

export type CreateNoteInput = z.infer<typeof CreateNoteSchema>;

export const ListNotesQuerySchema = z.object({
  // Query strings are text; `coerce` turns "10" into 10 and rejects "abc" and "1e9".
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).max(64).optional(),
});

export type ListNotesQuery = z.infer<typeof ListNotesQuerySchema>;

export const NoteIdParamSchema = z.object({ id: z.uuid() });

export interface Note {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface NotePage {
  items: Note[];
  /** Opaque. Pass it back as `cursor`; `null` means there is nothing after this page. */
  nextCursor: string | null;
}
