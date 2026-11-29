const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;

export type LogLevel = keyof typeof LEVELS;

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const satisfies readonly LogLevel[];

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export type LogSink = (level: LogLevel, line: string) => void;

/**
 * Workers Logs indexes JSON written through `console` and maps `console.warn` and
 * `console.error` onto severity. Emit one JSON object per line, never a free-form sentence,
 * and never put credentials or full request bodies in the fields.
 */
export const consoleSink: LogSink = (level, line) => {
  console[level](line);
};

export function createLogger(
  threshold: LogLevel,
  sink: LogSink = consoleSink,
  base: LogFields = {},
): Logger {
  const write = (level: LogLevel, message: string, fields?: LogFields): void => {
    if (LEVELS[level] < LEVELS[threshold]) {
      return;
    }
    // `level` and `message` come last so a caller's field can never overwrite them.
    sink(level, JSON.stringify({ ...base, ...fields, level, message }));
  };

  return {
    debug: (message, fields) => {
      write("debug", message, fields);
    },
    info: (message, fields) => {
      write("info", message, fields);
    },
    warn: (message, fields) => {
      write("warn", message, fields);
    },
    error: (message, fields) => {
      write("error", message, fields);
    },
  };
}
