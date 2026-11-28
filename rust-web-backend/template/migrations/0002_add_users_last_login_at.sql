-- 0002_add_users_last_login_at.sql
--
-- A worked example of an additive change, which is the only kind of schema change that can be
-- applied while the previous version of the code is still running:
--
--   1. `ADD COLUMN` with **no** `DEFAULT` and **no** `NOT NULL`. In PostgreSQL 11 and later even a
--      column with a constant default is a metadata-only change, but a nullable column is the case
--      that stays metadata-only regardless of what the default expression is — and it needs no
--      backfill, so a table of ten million rows is not rewritten.
--   2. No constraint that the old code could violate. The old code never writes this column, so
--      nothing it does can fail a new `CHECK`.
--   3. No index yet. An index is only worth its write cost when a query needs it, and no query
--      orders by `last_login_at` today; when one does, it arrives in the same migration as that
--      query. On a large table it should also be created outside this transaction with
--      `CREATE INDEX CONCURRENTLY`, which cannot run inside one.
--
-- The reverse (dropping a column) is the contract part: it takes two releases — stop writing and
-- stop reading, then drop — because the deploy that removes a column and the deploy that stops
-- using it are never the same one.

ALTER TABLE users
    ADD COLUMN last_login_at TIMESTAMPTZ;

COMMENT ON COLUMN users.last_login_at IS
    'When the account last authenticated successfully. NULL until the first login. Written by the login path, which deliberately does not bump updated_at: a login is not a profile edit.';
