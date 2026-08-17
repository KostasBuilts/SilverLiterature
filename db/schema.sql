/* ============================================================================
   SilverLiterature — Database Schema (Microsoft SQL Server 2019+)
   ============================================================================
   Run this in SQL Server Management Studio or Azure Data Studio (open it and
   press F5), or from a terminal:

       sqlcmd -S <server> -d <database> -i db/schema.sql

   The "GO" lines are batch separators those tools understand; they are not part
   of SQL itself, which is why the application never runs this file.

   ⚠  THIS FILE IS FOR AN EMPTY DATABASE ONLY.

   It creates the schema from nothing. The DROP statements below are commented
   out, because running them against a database that already holds real data
   would destroy it with no way back.

   To set up a fresh database: run this file as it stands.

   To change a database that already has data in it: do not touch this file —
   add a numbered script under db/migrations/ instead, the way
   001_add_activity_log.sql does. Run db/check-schema.sql at any time to see
   whether your database matches what the code expects.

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
   ============================================================================ */

-- ⚠  Deliberately commented out. Uncomment ONLY to wipe a throwaway database
-- and start again — it deletes every household, package and user you have.
-- Children before parents, so foreign keys never block a drop.
--
-- DROP TABLE IF EXISTS activity_log;
-- DROP TABLE IF EXISTS package_items;
-- DROP TABLE IF EXISTS packages;
-- DROP TABLE IF EXISTS standing_orders;
-- DROP TABLE IF EXISTS publication_issues;
-- DROP TABLE IF EXISTS publications;
-- DROP TABLE IF EXISTS publishers;
-- DROP TABLE IF EXISTS households;
-- DROP TABLE IF EXISTS sessions;
-- DROP TABLE IF EXISTS users;
-- GO

-- ---------------------------------------------------------------------------
-- users — everyone who can sign in
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                    INT IDENTITY(1,1) PRIMARY KEY,
    username              NVARCHAR(50)  NOT NULL UNIQUE,
    password_hash         CHAR(60)      NOT NULL,          -- bcrypt
    full_name             NVARCHAR(150) NOT NULL,
    role                  NVARCHAR(20)  NOT NULL DEFAULT 'assistant',
    is_active             BIT           NOT NULL DEFAULT 1,
    failed_login_attempts SMALLINT      NOT NULL DEFAULT 0,
    locked_until          DATETIME2     NULL,
    last_login_at         DATETIME2     NULL,
    created_at            DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_users_role CHECK (role IN ('admin', 'assistant'))
);
GO

-- ---------------------------------------------------------------------------
-- sessions — signed-in browsers (managed by src/sessionStore.js)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
    session_id NVARCHAR(128) NOT NULL PRIMARY KEY,
    expires    DATETIME2     NOT NULL,
    data       NVARCHAR(MAX) NULL,
    user_id    INT           NULL,
    CONSTRAINT FK_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
GO

CREATE INDEX IX_sessions_expires ON sessions (expires);
GO

-- ---------------------------------------------------------------------------
-- households — who receives literature. This is the unit that owns a standing
-- order and a delivery history, so a family and a single person work the same.
-- ---------------------------------------------------------------------------
CREATE TABLE households (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    name       NVARCHAR(150) NOT NULL,
    address    NVARCHAR(300) NULL,
    phone      NVARCHAR(30)  NULL,
    notes      NVARCHAR(MAX) NULL,
    is_active  BIT           NOT NULL DEFAULT 1,
    created_at DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
GO

-- ---------------------------------------------------------------------------
-- publishers — the people in a household, for contact and reference.
-- ---------------------------------------------------------------------------
CREATE TABLE publishers (
    id           INT IDENTITY(1,1) PRIMARY KEY,
    household_id INT           NOT NULL,
    name         NVARCHAR(150) NOT NULL,
    is_active    BIT           NOT NULL DEFAULT 1,
    CONSTRAINT FK_publishers_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
);
GO

CREATE INDEX IX_publishers_household ON publishers (household_id);
GO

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
    id            INT IDENTITY(1,1) PRIMARY KEY,
    name          NVARCHAR(150) NOT NULL,
    language      NVARCHAR(60)  NOT NULL,
    kind          NVARCHAR(40)  NOT NULL,
    font          NVARCHAR(10)  NULL,
    is_periodical BIT           NOT NULL DEFAULT 0,
    is_active     BIT           NOT NULL DEFAULT 1,
    created_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_publications_kind CHECK (kind IN (
        'Watchtower', 'Watchtower Study Edition', 'Meeting Workbook', 'Awake', 'Books', 'Other')),
    CONSTRAINT CK_publications_font CHECK (font IS NULL OR font IN ('regular', 'large')),
    -- SQL Server allows a single NULL here, which is what we want: one 'Awake,
    -- English, no font' row, and separate regular and large print rows for the
    -- kinds that have them.
    CONSTRAINT UQ_publications UNIQUE (name, language, font)
);
GO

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
    id             INT IDENTITY(1,1) PRIMARY KEY,
    publication_id INT           NOT NULL,
    label          NVARCHAR(100) NOT NULL,          -- 'August 2026', or 'Standard'
    sort_order     INT           NOT NULL,          -- 202608, or 0
    stock          INT           NOT NULL DEFAULT 0,
    created_at     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT UQ_issues UNIQUE (publication_id, label),
    -- Stock can reach zero but never go below it. The application relies on this
    -- when making up a package: it subtracts, and the database refuses if that
    -- would take the count negative.
    CONSTRAINT CK_issues_stock CHECK (stock >= 0)
);
GO

CREATE INDEX IX_issues_order ON publication_issues (publication_id, sort_order);
GO

-- ---------------------------------------------------------------------------
-- standing_orders — what a household expects every month.
--
-- Points at a publication, never at an issue: "one Greek Watchtower, every
-- month", not "the August one". Which issue is due is worked out from delivery
-- history each time a package is made up.
-- ---------------------------------------------------------------------------
CREATE TABLE standing_orders (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    household_id   INT      NOT NULL,
    publication_id INT      NOT NULL,
    quantity       SMALLINT NOT NULL DEFAULT 1,
    is_active      BIT      NOT NULL DEFAULT 1,
    CONSTRAINT FK_so_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT FK_so_publication FOREIGN KEY (publication_id) REFERENCES publications(id),
    CONSTRAINT CK_so_quantity CHECK (quantity > 0)
);
GO

-- One active order per household per publication. Checking this in code alone
-- would race: two people saving at once could both look, both find nothing, and
-- both insert. Inactive rows are excluded, so history is unaffected.
CREATE UNIQUE INDEX UQ_so_active
    ON standing_orders (household_id, publication_id)
    WHERE is_active = 1;
GO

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
    id             INT IDENTITY(1,1) PRIMARY KEY,
    household_id   INT           NOT NULL,
    status         NVARCHAR(20)  NOT NULL DEFAULT 'prepared',
    prepared_by    INT           NOT NULL,
    prepared_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    closed_at      DATETIME2     NULL,
    failure_reason NVARCHAR(255) NULL,
    CONSTRAINT FK_pkg_household FOREIGN KEY (household_id) REFERENCES households(id),
    CONSTRAINT FK_pkg_user FOREIGN KEY (prepared_by) REFERENCES users(id),
    CONSTRAINT CK_pkg_status CHECK (status IN ('prepared', 'delivered', 'failed', 'cancelled'))
);
GO

CREATE INDEX IX_pkg_household_status ON packages (household_id, status);
GO

CREATE TABLE package_items (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    package_id INT NOT NULL,
    issue_id   INT NOT NULL,
    quantity   INT NOT NULL,
    CONSTRAINT FK_pi_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
    CONSTRAINT FK_pi_issue FOREIGN KEY (issue_id) REFERENCES publication_issues(id),
    CONSTRAINT CK_pi_quantity CHECK (quantity > 0),
    CONSTRAINT UQ_pi UNIQUE (package_id, issue_id)
);
GO

-- Answering "has this household had this issue already?" reads this index.
CREATE INDEX IX_pi_issue ON package_items (issue_id);
GO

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
    id        BIGINT IDENTITY(1,1) PRIMARY KEY,
    at        DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    user_id   INT           NULL,
    user_name NVARCHAR(150) NOT NULL,
    action    NVARCHAR(60)  NOT NULL,      -- 'household.created', 'package.delivered', ...
    summary   NVARCHAR(400) NOT NULL,      -- what changed, in plain words
    CONSTRAINT FK_activity_user FOREIGN KEY (user_id) REFERENCES users(id)
);
GO

-- The log is read newest-first, which is what this index serves.
CREATE INDEX IX_activity_at ON activity_log (at DESC);
GO

/* ============================================================================
   Create the first administrator with:  npm run create-admin
   ============================================================================ */
