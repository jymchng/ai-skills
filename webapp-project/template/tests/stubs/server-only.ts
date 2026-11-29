/**
 * Test-only stand-in for the `server-only` package.
 *
 * The real package throws on import so that a client bundle can never pull in
 * server code. Next swaps it for an empty module through its bundler
 * conditions; Vitest does not apply those conditions, so any unit test that
 * imports a server module (auth, db, billing) would crash on that throw.
 * `resolve.alias` in vitest.config.ts points the specifier here instead, which
 * keeps the production guarantee without making server modules untestable.
 */
export {};
