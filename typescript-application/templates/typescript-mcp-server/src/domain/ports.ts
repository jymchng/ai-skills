import type { Note } from "./note";

export interface SearchQuery {
  readonly text?: string;
  readonly tag?: string;
  readonly limit: number;
  /** Zero-based offset into the deterministic result ordering. */
  readonly offset: number;
}

export interface SearchPage {
  readonly items: readonly Note[];
  /** Offset of the next page, absent when the result set is exhausted. */
  readonly nextOffset?: number;
}

/** Persistence port. Infrastructure implements it; nothing here knows how. */
export interface NoteRepository {
  insert(note: Note): Promise<void>;
  findById(id: string): Promise<Note | undefined>;
  remove(id: string): Promise<boolean>;
  /** Newest first, ties broken by id, so pagination is deterministic. */
  search(query: SearchQuery): Promise<SearchPage>;
  count(): Promise<number>;
  listAll(): Promise<readonly Note[]>;
}

export interface Clock {
  now(): Date;
}
