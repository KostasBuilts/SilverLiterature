/* ============================================================================
   SilverLiterature — Database Schema (SQLite)
   ============================================================================
   The application runs this file by itself the first time it starts with an
   empty database. There is nothing to run by hand.

   Changing it affects NEW databases only. To change a database that already has
   data in it, also add a numbered script under db/migrations/ (starting at
   002_description.sql). The application applies it at the next start.

   ----------------------------------------------------------------------------
   Ten tables:

     who we serve      households -> publishers
     what we hand out  publications -> publication_issues
     what they expect  standing_orders
     what went out     packages -> package_items
     who is using it   users, sessions
     what was changed  activity_log

   Stock lives on publication_issues as a plain number that assistants type in
   directly. The application keeps it honest at the two moments literature
   actually moves: making up a package takes copies off the shelf, and
   cancelling one puts them back.

   Dates are UTC text, '2026-08-15T10:30:00.000Z'. Yes/no columns are 0 or 1.
   COLLATE NOCASE makes comparing and sorting ignore case (for A-Z only).
   ============================================================================ */

-- ---------------------------------------------------------------------------
-- users — everyone who can sign in
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    username              TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash         TEXT    NOT NULL,          -- bcrypt
    full_name             TEXT    NOT NULL COLLATE NOCASE,
    role                  TEXT    NOT NULL DEFAULT 'assistant',
    is_active             INTEGER NOT NULL DEFAULT 1,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until          TEXT    NULL,
    last_login_at         TEXT    NULL,
    created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CONSTRAINT CK_users_role CHECK (role IN ('admin', 'assistant'))
) STRICT;

-- ---------------------------------------------------------------------------
-- sessions — signed-in browsers (managed by src/sessionStore.js)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
    session_id TEXT    NOT NULL PRIMARY KEY,
    expires    TEXT    NOT NULL,
    data       TEXT    NULL,
    user_id    INTEGER NULL,
    CONSTRAINT FK_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) STRICT;

CREATE INDEX IX_sessions_expires ON sessions (expires);

-- ---------------------------------------------------------------------------
-- households — who receives literature. This is the unit that owns a standing
-- order and a delivery history, so a family and a single person work the same.
-- ---------------------------------------------------------------------------
CREATE TABLE households (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL COLLATE NOCASE,
    address    TEXT    NULL,
    phone      TEXT    NULL,
    notes      TEXT    NULL,
    is_active  INTEGER NOT NULL DEFAULT 1,
    created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- ---------------------------------------------------------------------------
-- publishers — the people in a household, for contact and reference.
-- ---------------------------------------------------------------------------
CREATE TABLE publishers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id INTEGER NOT NULL,
    name         TEXT    NOT NULL COLLATE NOCASE,
    is_active    INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT FK_publishers_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
) STRICT;

CREATE INDEX IX_publishers_household ON publishers (household_id);

-- ---------------------------------------------------------------------------
-- publications — a title, in one language, in one font size.
--
-- The English and Greek Watchtower are separate rows, and so are the regular
-- and large print editions of the same title. Each is ordered, counted and
-- handed out on its own, so each needs its own row for stock to mean anything.
--
-- `font` is 'regular' or 'large' for the kinds that come both ways, and NULL
-- for the kinds that do not.
-- ---------------------------------------------------------------------------
CREATE TABLE publications (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL COLLATE NOCASE,
    language      TEXT    NOT NULL COLLATE NOCASE,
    kind          TEXT    NOT NULL,
    font          TEXT    NULL,
    is_periodical INTEGER NOT NULL DEFAULT 0,
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CONSTRAINT CK_publications_kind CHECK (kind IN (
        'Watchtower', 'Watchtower Study Edition', 'Meeting Workbook', 'Awake', 'Books', 'Other')),
    CONSTRAINT CK_publications_font CHECK (font IS NULL OR font IN ('regular', 'large'))
) STRICT;

-- One 'Awake, English, no font' row, and separate regular and large print rows
-- for the kinds that have them. IFNULL matters: SQLite treats every NULL as
-- different from every other, so without it duplicates would be allowed.
CREATE UNIQUE INDEX UQ_publications ON publications (name, language, IFNULL(font, ''));

-- ---------------------------------------------------------------------------
-- publication_issues — one dated instance of a publication, and its stock.
--
-- Monthly titles get a row per month. Everything else gets one row labelled
-- 'Standard', so shipments of books and packages containing them still point at
-- an issue and no query needs a special case.
--
-- `sort_order` puts issues in sequence: 202608 for August 2026, 202609 for
-- September, 0 for 'Standard'. Deciding what a household gets next means taking
-- the lowest sort_order they have not had yet.
-- ---------------------------------------------------------------------------
CREATE TABLE publication_issues (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    publication_id INTEGER NOT NULL,
    label          TEXT    NOT NULL COLLATE NOCASE,   -- 'August 2026', or 'Standard'
    sort_order     INTEGER NOT NULL,                  -- 202608, or 0
    stock          INTEGER NOT NULL DEFAULT 0,
    is_active      INTEGER NOT NULL DEFAULT 1,        -- 0 once removed as past
    created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CONSTRAINT FK_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT UQ_issues UNIQUE (publication_id, label),
    -- Stock can reach zero but never go below it. The application relies on this
    -- when making up a package: it subtracts, and the database refuses if that
    -- would take the count negative.
    CONSTRAINT CK_issues_stock CHECK (stock >= 0)
) STRICT;

CREATE INDEX IX_issues_order ON publication_issues (publication_id, sort_order);

-- ---------------------------------------------------------------------------
-- standing_orders — what a household expects every month.
--
-- Points at a publication, never at an issue: "one Greek Watchtower, every
-- month", not "the August one". Which issue is due is worked out from delivery
-- history each time a package is made up.
-- ---------------------------------------------------------------------------
CREATE TABLE standing_orders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id   INTEGER NOT NULL,
    publication_id INTEGER NOT NULL,
    quantity       INTEGER NOT NULL DEFAULT 1,
    is_active      INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT FK_so_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT FK_so_publication FOREIGN KEY (publication_id) REFERENCES publications(id),
    CONSTRAINT CK_so_quantity CHECK (quantity > 0)
) STRICT;

-- One active order per household per publication. Checking this in code alone
-- would race: two people saving at once could both look, both find nothing, and
-- both insert. Inactive rows are excluded, so history is unaffected.
CREATE UNIQUE INDEX UQ_so_active
    ON standing_orders (household_id, publication_id)
    WHERE is_active = 1;

-- ---------------------------------------------------------------------------
-- packages — literature going out to one household on one occasion.
--
--     prepared -> delivered      they took it
--              -> failed         nobody home, try again later
--              -> cancelled      made up by mistake, put it back
--
-- Cancelling returns the copies to stock. The other two do not, because the
-- literature really did leave the shelf.
-- ---------------------------------------------------------------------------
CREATE TABLE packages (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id   INTEGER NOT NULL,
    status         TEXT    NOT NULL DEFAULT 'prepared',
    prepared_by    INTEGER NOT NULL,
    prepared_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    closed_at      TEXT    NULL,
    failure_reason TEXT    NULL,
    CONSTRAINT FK_pkg_household FOREIGN KEY (household_id) REFERENCES households(id),
    CONSTRAINT FK_pkg_user FOREIGN KEY (prepared_by) REFERENCES users(id),
    CONSTRAINT CK_pkg_status CHECK (status IN ('prepared', 'delivered', 'failed', 'cancelled'))
) STRICT;

CREATE INDEX IX_pkg_household_status ON packages (household_id, status);

CREATE TABLE package_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    package_id INTEGER NOT NULL,
    issue_id   INTEGER NOT NULL,
    quantity   INTEGER NOT NULL,
    CONSTRAINT FK_pi_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
    CONSTRAINT FK_pi_issue FOREIGN KEY (issue_id) REFERENCES publication_issues(id),
    CONSTRAINT CK_pi_quantity CHECK (quantity > 0),
    CONSTRAINT UQ_pi UNIQUE (package_id, issue_id)
) STRICT;

-- Answering "has this household had this issue already?" reads this index.
CREATE INDEX IX_pi_issue ON package_items (issue_id);

-- ---------------------------------------------------------------------------
-- activity_log — a record of every change, for administrators to review.
--
-- Rows are only ever inserted, never changed or removed: a history that can be
-- quietly edited is not a history.
--
-- `user_name` is copied in rather than looked up through the join. An entry
-- should still read correctly years later, even if that person has since been
-- renamed or their account switched off.
-- ---------------------------------------------------------------------------
CREATE TABLE activity_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    user_id   INTEGER NULL,
    user_name TEXT    NOT NULL COLLATE NOCASE,
    action    TEXT    NOT NULL,      -- 'household.created', 'package.delivered', ...
    summary   TEXT    NOT NULL,      -- what changed, in plain words
    CONSTRAINT FK_activity_user FOREIGN KEY (user_id) REFERENCES users(id)
) STRICT;

-- The log is read newest-first, which is what this index serves.
CREATE INDEX IX_activity_at ON activity_log (at DESC);

/* ============================================================================
   Create the first administrator with:  npm run create-admin
   ============================================================================ */
