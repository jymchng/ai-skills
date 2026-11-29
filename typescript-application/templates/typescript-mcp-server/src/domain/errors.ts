/**
 * Domain errors carry a stable machine-readable `code` and a message that is safe
 * to show to a model or a user. They never wrap secrets or internals: the protocol
 * layer returns `message` verbatim, so anything put here is disclosed.
 */
export type DomainErrorCode = "NOT_FOUND" | "INVALID";

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class NoteNotFoundError extends DomainError {
  constructor(id: string) {
    super("NOT_FOUND", `No note with id "${id}".`);
  }
}

export class InvalidNoteError extends DomainError {
  constructor(message: string) {
    super("INVALID", message);
  }
}
