import { setupServer } from "msw/node";

import { handlers } from "./handlers";

/**
 * The MSW server shared by every test file.
 *
 * WHY one instance for the whole run: `setupServer` patches Node's HTTP layer
 * globally, and creating a second instance leaks the first one's listeners. The
 * lifecycle lives in `tests/setup.ts` (`listen` once, `resetHandlers` after each
 * test, `close` at the end), so individual tests never start or stop it.
 *
 * `onUnhandledRequest` is configured at `listen()` time, not here, because that
 * is where MSW accepts it; the setup file passes `"error"` so an undeclared
 * request fails the test instead of escaping to the network.
 */
export const server = setupServer(...handlers);
