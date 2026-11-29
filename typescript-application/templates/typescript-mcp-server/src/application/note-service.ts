import { randomUUID } from "node:crypto";
import { NoteNotFoundError } from "../domain/errors";
import { NOTE_LIMITS, normaliseNewNote, type NewNote, type Note } from "../domain/note";
import type { Clock, NoteRepository, SearchPage } from "../domain/ports";

export interface SearchParams {
  readonly text?: string;
  readonly tag?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface ReindexOptions {
  /** Simulated work per note. A real indexer replaces the delay with I/O. */
  readonly delayMs: number;
  /** Aborted when the request is cancelled or the connection closes. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void | Promise<void>;
}

export type ReindexResult = {
  readonly indexed: number;
  readonly total: number;
  readonly cancelled: boolean;
};

/**
 * Use cases for notes. Plain functions over injected ports: no framework, no
 * protocol types, no global state — so the same service can sit behind MCP, HTTP
 * or a CLI.
 */
export interface NoteService {
  create(input: NewNote): Promise<Note>;
  get(id: string): Promise<Note>;
  remove(id: string): Promise<void>;
  search(params: SearchParams): Promise<SearchPage>;
  count(): Promise<number>;
  reindex(options: ReindexOptions): Promise<ReindexResult>;
}

export interface NoteServiceDeps {
  readonly repository: NoteRepository;
  readonly clock?: Clock;
  readonly generateId?: () => string;
}

const systemClock: Clock = { now: () => new Date() };

/** Resolves after `ms`, or immediately when `signal` aborts. */
function abortableDelay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms <= 0 || signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

export function createNoteService(deps: NoteServiceDeps): NoteService {
  const { repository } = deps;
  const clock = deps.clock ?? systemClock;
  const generateId = deps.generateId ?? randomUUID;

  return {
    async create(input) {
      const normalised = normaliseNewNote(input);
      const now = clock.now();
      const note: Note = { id: generateId(), ...normalised, createdAt: now, updatedAt: now };
      await repository.insert(note);
      return note;
    },

    async get(id) {
      const note = await repository.findById(id);
      if (note === undefined) throw new NoteNotFoundError(id);
      return note;
    },

    async remove(id) {
      if (!(await repository.remove(id))) throw new NoteNotFoundError(id);
    },

    search(params) {
      const limit = Math.min(params.limit ?? NOTE_LIMITS.pageSizeDefault, NOTE_LIMITS.pageSizeMax);
      return repository.search({
        ...(params.text === undefined ? {} : { text: params.text }),
        ...(params.tag === undefined ? {} : { tag: params.tag }),
        limit,
        offset: params.offset ?? 0,
      });
    },

    count: () => repository.count(),

    async reindex({ delayMs, signal, onProgress }) {
      const total = (await repository.listAll()).length;
      // A function, not a property read: `signal.aborted` can flip during any await,
      // and TypeScript would otherwise narrow the second check to "never aborted".
      const aborted = (): boolean => signal?.aborted === true;
      let indexed = 0;
      while (indexed < total) {
        if (aborted()) return { indexed, total, cancelled: true };
        await abortableDelay(delayMs, signal);
        if (aborted()) return { indexed, total, cancelled: true };
        indexed += 1;
        await onProgress?.(indexed, total);
      }
      return { indexed, total, cancelled: false };
    },
  };
}
