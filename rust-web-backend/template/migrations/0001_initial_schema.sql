-- 0001_initial_schema.sql
--
-- The schema the template's code expects. It is the authority: `src/modules/auth/store.rs` and
-- `src/modules/users/repository.rs` each repeat the subset they use so those files can be read on
-- their own, and this file is what makes the repetition true.
--
-- Everything here is applied by `sqlx::migrate!("./migrations")` in `src/database/pool.rs` before
-- the router is built, under a database advisory lock, so several replicas starting at once cannot
-- apply the same migration twice. `sqlx` runs each migration file inside one transaction, which is
-- why there is no `BEGIN`/`COMMIT` here: a second `BEGIN` would only log "there is already a
-- transaction in progress", and a `COMMIT` would end `sqlx`'s transaction early.
--
-- Conventions
-- -----------
-- * `TIMESTAMPTZ`, never `TIMESTAMP`: a value without a time zone is a bug that only shows up
--   when a deployment changes region.
-- * `TEXT` with a `CHECK`, never `VARCHAR(n)`: in PostgreSQL the length limit is a constraint
--   either way, and `CHECK` lets the error say why the value was refused.
-- * The application supplies identifiers (`UUID` v4) so a row's id is known before it is written —
--   the refresh token's `jti` has to match its row. `gen_random_uuid()` is a default only so that
--   a hand-written `INSERT` during an incident does not have to invent one.
-- * Constraints that duplicate a rule already enforced in Rust are deliberate. The Rust rule
--   produces the 422; the constraint is what stops a script, a migration or a future service from
--   writing a row the API would have refused.

-- ---------------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------------
-- Written by two modules and read by both: `auth` reads `password_hash` and `is_active` to decide
-- whether a login may proceed, `users` reads the profile columns and never selects the hash.
CREATE TABLE users (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Stored lowercased and trimmed. `users_email_is_lowercase` is what makes the unique index
    -- below case-insensitive in practice: `Someone@Example.test` and `someone@example.test` cannot
    -- both exist because the second one cannot be stored at all.
    email         TEXT        NOT NULL,
    password_hash TEXT        NOT NULL,

    display_name  TEXT        NOT NULL,
    role          TEXT        NOT NULL,
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,

    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Maintained by the application: `repository::update` sets it in the same statement that
    -- changes the profile. A trigger would cover writers outside the application as well, at the
    -- cost of `now()` being the trigger's transaction time rather than the statement's; with one
    -- writer, the explicit assignment is easier to reason about and easier to test.
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT users_email_unique UNIQUE (email),
    CONSTRAINT users_email_is_lowercase CHECK (email = lower(email)),
    CONSTRAINT users_email_is_trimmed CHECK (email = btrim(email)),
    CONSTRAINT users_email_length CHECK (char_length(email) BETWEEN 3 AND 254),
    CONSTRAINT users_display_name_is_not_blank CHECK (char_length(btrim(display_name)) > 0),
    CONSTRAINT users_display_name_length CHECK (char_length(display_name) <= 80),
    CONSTRAINT users_password_hash_is_not_blank CHECK (password_hash <> ''),
    -- Not a lookup table while there are two roles. When roles become data this becomes a
    -- foreign key, and this constraint is what tells you that day has arrived.
    CONSTRAINT users_role_is_known CHECK (role IN ('user', 'admin')),
    CONSTRAINT users_updated_at_follows_created_at CHECK (updated_at >= created_at)
);

COMMENT ON TABLE users IS 'One account. Owned by the migration, written by the auth and users modules.';
COMMENT ON COLUMN users.email IS 'Lowercased and trimmed on write; enforced by CHECK, so the unique index is effectively case-insensitive.';
COMMENT ON COLUMN users.password_hash IS 'Argon2id PHC string. Never selected outside the auth module, never logged.';
COMMENT ON COLUMN users.role IS 'user or admin. Parsed by Role::parse; an unknown value is a 500, never a default.';
COMMENT ON COLUMN users.is_active IS 'FALSE disables authentication without deleting the account.';
COMMENT ON COLUMN users.updated_at IS 'Set by the application on every profile write; last_login_at is deliberately not a profile write.';

-- The list endpoint's order: `users_created_at_idx` matches `ORDER BY created_at DESC, id DESC`
-- exactly, including the tiebreaker that keeps a client's page walk stable when two accounts are
-- created in the same millisecond.
CREATE INDEX users_created_at_idx ON users (created_at DESC, id DESC);

-- The "is this the last active administrator?" count. Partial, so the index holds only the handful
-- of rows the query can return, and covering, so the count never touches the heap.
CREATE INDEX users_active_admin_idx ON users (role) WHERE role = 'admin' AND is_active;

-- ---------------------------------------------------------------------------
-- refresh_tokens
-- ---------------------------------------------------------------------------
-- One row per issued refresh token, keyed by the token's `jti`. Access tokens are stateless and
-- have no row: they cannot be revoked, which is why they are short-lived. A refresh token can be
-- revoked because this row exists.
CREATE TABLE refresh_tokens (
    -- The token's `jti` claim. Supplied by the application: the token is signed with it, so a
    -- database-generated id could not be used in the token that references it.
    id          UUID        PRIMARY KEY,

    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,

    -- Rotation chain. Every token descended from one login shares a family id, so presenting an
    -- already-rotated token can revoke the whole chain instead of one link.
    family_id   UUID        NOT NULL,

    issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,

    -- The token that replaced this one during rotation. `ON DELETE SET NULL` rather than
    -- `CASCADE`: deleting the replacement must not delete the audit trail of the rotation.
    replaced_by UUID        REFERENCES refresh_tokens (id) ON DELETE SET NULL,

    CONSTRAINT refresh_tokens_expiry_follows_issue CHECK (expires_at > issued_at)
    -- There is deliberately no `revoked_at >= issued_at` constraint, although it looks like the
    -- obvious companion to the one above: `issued_at` is written by the application (it has to
    -- match the token's `iat`, which is signed) while `revoked_at` is `now()` from the database.
    -- Those are two clocks. With a few seconds of skew, the "obviously correct" constraint would
    -- fail a routine rotation and answer 500 to a request that was entirely valid, which is a far
    -- worse outcome than a row whose two timestamps disagree by a second.
);

COMMENT ON TABLE refresh_tokens IS 'Issued refresh tokens. A row is what makes revocation possible; deleting the user deletes the rows.';
COMMENT ON COLUMN refresh_tokens.id IS 'The token jti. Written by the application because the signed token already contains it.';
COMMENT ON COLUMN refresh_tokens.revoked_at IS 'Set on rotation and on logout. Reuse of a revoked token revokes the whole family.';

-- "Every session of this user", and the cascade path.
CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);

-- `revoke_family` filters `family_id = $1 AND revoked_at IS NULL`; the partial index holds only
-- live tokens, which is the smaller side and the only side that query reads.
CREATE INDEX refresh_tokens_live_family_idx
    ON refresh_tokens (family_id)
    WHERE revoked_at IS NULL;

-- Sweeping expired rows: `DELETE FROM refresh_tokens WHERE expires_at < now()`.
CREATE INDEX refresh_tokens_expires_at_idx ON refresh_tokens (expires_at);
