/* ============================================================================
   SilverLiterature — Database Schema (MySQL 8.0.16 or later)
   ============================================================================
   Create the database, then load this file:

       mysql -u root -p -e "CREATE DATABASE silverliterature
                            CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
       mysql -u root -p silverliterature < db/schema.sql

   Why 8.0.16: CHECK constraints are only enforced from that version. On
   anything older they are parsed and silently ignored, so the rules below would
   look present while doing nothing.

   ⚠  THIS FILE IS FOR AN EMPTY DATABASE ONLY.

   It builds the schema from nothing. The DROP statements are commented out, so
   running it cannot destroy data by accident. To change a database that already
   holds data, add a numbered script under db/migrations/ instead.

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

   Every table is utf8mb4 so that Greek — and anything else — is stored
   correctly. MySQL's older "utf8" is a three-byte subset and is not the same
   thing.

   Times are stored as UTC. DATETIME is used rather than TIMESTAMP because
   TIMESTAMP silently converts to and from the connection's time zone, which
   makes a value mean different things depending on who is reading it.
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

-- ---------------------------------------------------------------------------
-- users — everyone who can sign in
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                    INT AUTO_INCREMENT PRIMARY KEY,
    username              VARCHAR(50)  NOT NULL UNIQUE,
    password_hash         CHAR(60)     NOT NULL,               -- bcrypt
    full_name             VARCHAR(150) NOT NULL,
    role                  VARCHAR(20)  NOT NULL DEFAULT 'assistant',
    is_active             BOOLEAN      NOT NULL DEFAULT TRUE,
    failed_login_attempts SMALLINT     NOT NULL DEFAULT 0,
    locked_until          DATETIME     NULL,
    last_login_at         DATETIME     NULL,
    created_at            DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
    CONSTRAINT ck_users_role CHECK (role IN ('admin', 'assistant'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- sessions — signed-in browsers (managed by src/sessionStore.js)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
    session_id VARCHAR(128) NOT NULL PRIMARY KEY,
    expires    DATETIME     NOT NULL,
    data       TEXT         NULL,
    user_id    INT          NULL,
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX ix_sessions_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- households — who receives literature. This is the unit that owns a standing
-- order and a delivery history, so a family and a single person work the same.
-- ---------------------------------------------------------------------------
CREATE TABLE households (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(150) NOT NULL,
    address    VARCHAR(300) NULL,
    phone      VARCHAR(30)  NULL,
    notes      TEXT         NULL,
    is_active  BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP())
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- publishers — the people in a household, for contact and reference.
-- ---------------------------------------------------------------------------
CREATE TABLE publishers (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    household_id INT          NOT NULL,
    name         VARCHAR(150) NOT NULL,
    is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
    CONSTRAINT fk_publishers_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    INDEX ix_publishers_household (household_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
    id            INT AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(150) NOT NULL,
    language      VARCHAR(60)  NOT NULL,
    kind          VARCHAR(40)  NOT NULL,
    font          VARCHAR(10)  NULL,
    is_periodical BOOLEAN      NOT NULL DEFAULT FALSE,
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),

    -- MySQL lets a unique index hold any number of NULLs, so a plain
    -- UNIQUE(name, language, font) would happily accept two identical rows
    -- whenever font is NULL — exactly the kinds with no print-size choice.
    -- This column stands in for font with a real value, so the rule below
    -- actually bites, while `font` itself stays honestly NULL.
    font_key VARCHAR(10) GENERATED ALWAYS AS (IFNULL(font, '-')) STORED,

    CONSTRAINT ck_publications_kind CHECK (kind IN (
        'Watchtower', 'Watchtower Study Edition', 'Meeting Workbook', 'Awake', 'Books', 'Other')),
    CONSTRAINT ck_publications_font CHECK (font IS NULL OR font IN ('regular', 'large')),
    CONSTRAINT uq_publications UNIQUE (name, language, font_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- publication_issues — one dated instance of a publication, and its stock.
--
-- Monthly titles get a row per month. Everything else gets one row labelled
-- 'Standard', so packages containing a book still point at an issue and no
-- query needs a special case.
--
-- `sort_order` puts issues in sequence: 202608 for August 2026, 202609 for
-- September, 0 for 'Standard'. Deciding what a household gets next means taking
-- the lowest sort_order they have not had yet.
-- ---------------------------------------------------------------------------
CREATE TABLE publication_issues (
    id             INT AUTO_INCREMENT PRIMARY KEY,
    publication_id INT          NOT NULL,
    label          VARCHAR(100) NOT NULL,          -- 'August 2026', or 'Standard'
    sort_order     INT          NOT NULL,          -- 202608, or 0
    stock          INT          NOT NULL DEFAULT 0,
    created_at     DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
    CONSTRAINT fk_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT uq_issues UNIQUE (publication_id, label),
    -- Stock can reach zero but never go below it. The application leans on this
    -- when making up a package: it subtracts, and the database refuses if that
    -- would take the count negative.
    CONSTRAINT ck_issues_stock CHECK (stock >= 0),
    INDEX ix_issues_order (publication_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- standing_orders — what a household expects every month.
--
-- Points at a publication, never at an issue: "one Greek Watchtower, every
-- month", not "the August one". Which issue is due is worked out from delivery
-- history each time a package is made up.
-- ---------------------------------------------------------------------------
CREATE TABLE standing_orders (
    id             INT      AUTO_INCREMENT PRIMARY KEY,
    household_id   INT      NOT NULL,
    publication_id INT      NOT NULL,
    quantity       SMALLINT NOT NULL DEFAULT 1,
    is_active      BOOLEAN  NOT NULL DEFAULT TRUE,

    -- A household may only have one ACTIVE order per publication, while keeping
    -- any number of old inactive ones.
    --
    -- SQL Server expresses that with an index that carries a WHERE clause.
    -- MySQL has no such thing, so this column holds the publication id only
    -- while the order is live and NULL once it is not. Because MySQL treats
    -- every NULL in a unique index as distinct, the rule then applies to active
    -- rows and ignores the rest. Checking it in code alone would race: two
    -- people saving at once could both look, both find nothing, and both insert.
    active_publication_id INT GENERATED ALWAYS AS (IF(is_active, publication_id, NULL)) STORED,

    CONSTRAINT fk_so_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT fk_so_publication FOREIGN KEY (publication_id) REFERENCES publications(id),
    CONSTRAINT ck_so_quantity CHECK (quantity > 0),
    CONSTRAINT uq_so_active UNIQUE (household_id, active_publication_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
    id             INT          AUTO_INCREMENT PRIMARY KEY,
    household_id   INT          NOT NULL,
    status         VARCHAR(20)  NOT NULL DEFAULT 'prepared',
    prepared_by    INT          NOT NULL,
    prepared_at    DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
    closed_at      DATETIME     NULL,
    failure_reason VARCHAR(255) NULL,
    CONSTRAINT fk_pkg_household FOREIGN KEY (household_id) REFERENCES households(id),
    CONSTRAINT fk_pkg_user FOREIGN KEY (prepared_by) REFERENCES users(id),
    CONSTRAINT ck_pkg_status CHECK (status IN ('prepared', 'delivered', 'failed', 'cancelled')),
    INDEX ix_pkg_household_status (household_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE package_items (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    package_id INT NOT NULL,
    issue_id   INT NOT NULL,
    quantity   INT NOT NULL,
    CONSTRAINT fk_pi_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
    CONSTRAINT fk_pi_issue FOREIGN KEY (issue_id) REFERENCES publication_issues(id),
    CONSTRAINT ck_pi_quantity CHECK (quantity > 0),
    CONSTRAINT uq_pi UNIQUE (package_id, issue_id),
    -- Answering "has this household had this issue already?" reads this index.
    INDEX ix_pi_issue (issue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- activity_log — a record of every change, for administrators to review.
--
-- Rows are only ever inserted, never changed or removed: a history that can be
-- quietly edited is not a history.
--
-- `user_name` is copied in rather than looked up through the join, so an entry
-- still reads correctly years later even if that person has since been renamed
-- or their account switched off.
-- ---------------------------------------------------------------------------
CREATE TABLE activity_log (
    id        BIGINT AUTO_INCREMENT PRIMARY KEY,
    at        DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
    user_id   INT          NULL,
    user_name VARCHAR(150) NOT NULL,
    action    VARCHAR(60)  NOT NULL,      -- 'household.created', 'package.delivered', ...
    summary   VARCHAR(400) NOT NULL,      -- what changed, in plain words
    CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users(id),
    -- The log is read newest-first, which is what this index serves.
    INDEX ix_activity_at (at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

/* ============================================================================
   Create the first administrator with:  npm run create-admin
   ============================================================================ */
