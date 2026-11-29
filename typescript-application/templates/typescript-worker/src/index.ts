import { createApp } from "./app";
import { createMemoryNoteStore } from "./modules/notes/store";

/**
 * Worker entry point: wire dependencies, export the app. Cloudflare calls `fetch(request,
 * env, ctx)` on the default export; Hono's app implements exactly that contract, and WinterJS's
 * Cloudflare mode on Wasmer Edge looks for the same `default.fetch`.
 *
 * The store is created once per isolate. That is fine for a demo and wrong for real data:
 * isolates are evicted without notice, and two isolates never share memory. Replace it with a
 * KV, D1 or Hyperdrive-backed `NoteStore` (docs/deployment/cloudflare-workers.md).
 */
export default createApp({ store: createMemoryNoteStore() });
