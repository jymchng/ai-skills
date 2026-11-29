import type { CreateNoteInput, Note, NotePage } from "./schemas";

/**
 * The only thing the routes know about storage. Swap the implementation, not the routes:
 *
 * - `createMemoryNoteStore` (below) keeps notes in the isolate's memory. Workers isolates are
 *   created and evicted by the platform, so this is a demo store, not a database.
 * - A Workers KV, D1 or Hyperdrive-backed store implements the same four methods and is
 *   chosen in `src/index.ts` from `env`. See docs/deployment/cloudflare-workers.md.
 */
export interface NoteStore {
  list(options: { limit: number; after?: string | undefined }): Promise<NotePage>;
  get(id: string): Promise<Note | null>;
  create(input: CreateNoteInput): Promise<Note>;
  delete(id: string): Promise<boolean>;
}

/** Thrown by `list` when `after` names a note the store does not know (stale or forged cursor). */
export class InvalidCursorError extends Error {
  constructor(cursor: string) {
    super(`Unknown cursor: ${cursor}`);
    this.name = "InvalidCursorError";
  }
}

export interface MemoryStoreOptions {
  newId?: () => string;
  now?: () => Date;
}

export function createMemoryNoteStore(options: MemoryStoreOptions = {}): NoteStore {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const now = options.now ?? (() => new Date());
  // A Map iterates in insertion order, which is the listing order.
  const notes = new Map<string, Note>();

  return {
    list({ limit, after }) {
      const all = [...notes.values()];
      const position = after === undefined ? -1 : all.findIndex((note) => note.id === after);
      if (after !== undefined && position === -1) {
        return Promise.reject(new InvalidCursorError(after));
      }
      const start = position + 1;
      const items = all.slice(start, start + limit);
      const last = items.at(-1);
      const hasMore = start + limit < all.length;
      return Promise.resolve({ items, nextCursor: hasMore && last ? last.id : null });
    },
    get(id) {
      return Promise.resolve(notes.get(id) ?? null);
    },
    create(input) {
      const note: Note = {
        id: newId(),
        title: input.title,
        body: input.body,
        createdAt: now().toISOString(),
      };
      notes.set(note.id, note);
      return Promise.resolve(note);
    },
    delete(id) {
      return Promise.resolve(notes.delete(id));
    },
  };
}
