import type { Logger } from "./logger";

/**
 * `Env` is declared globally by `worker-configuration.d.ts`, which `wrangler types` generates
 * from wrangler.jsonc (vars, secrets, bindings). Never edit that file; change the config and
 * regenerate it.
 */
export interface AppEnv {
  Bindings: Env;
  Variables: {
    requestId: string;
    logger: Logger;
  };
}
