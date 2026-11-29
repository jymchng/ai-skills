import type { Note } from "../domain/note";
import type { NoteRepository, SearchPage, SearchQuery } from "../domain/ports";

/**
 * Process-local repository. It exists so the template runs with no external
 * service; replace it with a database-backed implementation of `NoteRepository`
 * for anything that must survive a restart or run on more than one instance.
 */
export function createInMemoryNoteRepository(seed: readonly Note[] = []): NoteRepository {
  const notes = new Map<string, Note>(seed.map((note) => [note.id, note]));

  const ordered = (): Note[] =>
    [...notes.values()].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
    );

  return {
    insert(note) {
      notes.set(note.id, note);
      return Promise.resolve();
    },
    findById(id) {
      return Promise.resolve(notes.get(id));
    },
    remove(id) {
      return Promise.resolve(notes.delete(id));
    },
    search(query: SearchQuery): Promise<SearchPage> {
      const text = query.text?.toLowerCase();
      const matches = ordered().filter(
        (note) =>
          (text === undefined ||
            note.title.toLowerCase().includes(text) ||
            note.body.toLowerCase().includes(text)) &&
          (query.tag === undefined || note.tags.includes(query.tag)),
      );
      const items = matches.slice(query.offset, query.offset + query.limit);
      const next = query.offset + items.length;
      return Promise.resolve(next < matches.length ? { items, nextOffset: next } : { items });
    },
    count() {
      return Promise.resolve(notes.size);
    },
    listAll() {
      return Promise.resolve(ordered());
    },
  };
}
