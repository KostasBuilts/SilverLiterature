/* ============================================================================
   SilverLiterature — Database Schema (Microsoft SQL Server 2019+)
   ============================================================================
   Run this once, by hand, in SQL Server Management Studio or Azure Data Studio
   (open the file and press F5), or from a terminal:

       sqlcmd -S <server> -d <database> -i db/schema.sql

   The "GO" lines are batch separators that those tools understand. They are not
   part of SQL itself, which is why the application never runs this file.

   ----------------------------------------------------------------------------
   Twelve tables and one view. The shape follows the actual job:

     who we serve      households -> publishers
     what we hand out  publications -> publication_issues
     what they expect  standing_orders
     what came in      shipments -> shipment_items
     what went out     packages -> package_items
     corrections       stock_adjustments
     who is using it   users, sessions

   How stock is calculated
   -----------------------
   There is no "quantity in stock" column anywhere, on purpose. A stored count
   drifts: someone updates it twice, or a crash lands between two writes, and
   afterwards nothing tells you which number was right. Instead stock is worked
   out from the events that actually moved literature:

       received - handed out + corrections

   Those three come from shipment_items, package_items and stock_adjustments,
   and the issue_stock view at the bottom of this file does the arithmetic. It
   is always right by construction, and every number can be traced back to the
   shipment or package that caused it.
   ============================================================================ */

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
-- order and a delivery history, so a family and a single person are handled
-- exactly the same way.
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
-- publishers — the people in a household. Recorded for contact and reference;
-- distribution itself always happens at the household level.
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
-- publications — a title in one language. The English and Greek Watchtower are
-- two rows here, which keeps a standing order a plain reference to one of them.
--
-- `language` and `kind` are plain text rather than lookup tables. With a
-- handful of values that never need their own screens, two extra tables and two
-- extra joins on every query buy nothing.
-- ---------------------------------------------------------------------------
CREATE TABLE publications (
    id            INT IDENTITY(1,1) PRIMARY KEY,
    name          NVARCHAR(150) NOT NULL,
    language      NVARCHAR(60)  NOT NULL,          -- 'English', 'Greek'
    kind          NVARCHAR(60)  NOT NULL,          -- 'Watchtower', 'Workbook', 'Brochure', 'Book'
    is_periodical BIT           NOT NULL DEFAULT 0,
    is_active     BIT           NOT NULL DEFAULT 1,
    created_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_publications UNIQUE (name, language)
);
GO

-- ---------------------------------------------------------------------------
-- publication_issues — one dated instance of a publication.
--
-- Monthly titles get one row per month. Everything else gets a single row
-- labelled 'Standard'. That way shipments, packages and stock always point at
-- an issue, and no query ever needs a special case for books.
--
-- `sort_order` is what puts issues in sequence: 202608 for August 2026, 202609
-- for September, and 0 for a 'Standard' issue. Deciding what a household should
-- receive next means taking the lowest sort_order they have not had yet.
-- ---------------------------------------------------------------------------
CREATE TABLE publication_issues (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    publication_id INT           NOT NULL,
    label          NVARCHAR(100) NOT NULL,          -- 'August 2026', or 'Standard'
    sort_order     INT           NOT NULL,          -- 202608, or 0
    created_at     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT UQ_issues UNIQUE (publication_id, label)
);
GO

CREATE INDEX IX_issues_order ON publication_issues (publication_id, sort_order);
GO

-- ---------------------------------------------------------------------------
-- standing_orders — what a household expects every month.
--
-- Deliberately points at a publication, never at an issue: "one Greek
-- Watchtower, every month", not "the August one". Which issue is due is worked
-- out from delivery history each time a package is prepared.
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

-- A household may only have one active order per publication. Checking this in
-- code alone would race: two people saving at once could both look, both find
-- nothing, and both insert. Old inactive rows are excluded by the WHERE clause,
-- so history is unaffected.
CREATE UNIQUE INDEX UQ_so_active
    ON standing_orders (household_id, publication_id)
    WHERE is_active = 1;
GO

-- ---------------------------------------------------------------------------
-- shipments — literature arriving. Everything that increases stock.
-- ---------------------------------------------------------------------------
CREATE TABLE shipments (
    id            INT IDENTITY(1,1) PRIMARY KEY,
    received_date DATE          NOT NULL,
    notes         NVARCHAR(500) NULL,
    received_by   INT           NOT NULL,
    created_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_shipments_user FOREIGN KEY (received_by) REFERENCES users(id)
);
GO

CREATE TABLE shipment_items (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    shipment_id INT NOT NULL,
    issue_id    INT NOT NULL,
    quantity    INT NOT NULL,
    CONSTRAINT FK_si_shipment FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,
    CONSTRAINT FK_si_issue FOREIGN KEY (issue_id) REFERENCES publication_issues(id),
    CONSTRAINT CK_si_quantity CHECK (quantity > 0),
    CONSTRAINT UQ_si UNIQUE (shipment_id, issue_id)
);
GO

CREATE INDEX IX_si_issue ON shipment_items (issue_id);
GO

-- ---------------------------------------------------------------------------
-- packages — literature going out to one household on one occasion.
--
-- Status moves in one direction:
--
--     prepared -> delivered      they took it
--              -> failed         nobody home, come back later
--              -> cancelled      prepared by mistake, put it back
--
-- A cancelled package returns its copies to stock; the other two do not, since
-- the literature really did leave the shelf.
-- ---------------------------------------------------------------------------
CREATE TABLE packages (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    household_id   INT           NOT NULL,
    status         NVARCHAR(20)  NOT NULL DEFAULT 'prepared',
    prepared_by    INT           NOT NULL,
    prepared_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    closed_at      DATETIME2     NULL,              -- when it became delivered/failed/cancelled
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
-- stock_adjustments — corrections that no shipment or package explains:
-- water damage, a recount, copies handed back.
--
-- Negative to remove copies, positive to add them. Rows are never edited or
-- deleted; a wrong adjustment is fixed by entering the opposite one, so the
-- reason for every change stays on the record.
-- ---------------------------------------------------------------------------
CREATE TABLE stock_adjustments (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    issue_id   INT           NOT NULL,
    quantity   INT           NOT NULL,          -- negative removes, positive adds
    reason     NVARCHAR(255) NOT NULL,
    created_by INT           NOT NULL,
    created_at DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_adj_issue FOREIGN KEY (issue_id) REFERENCES publication_issues(id),
    CONSTRAINT FK_adj_user FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT CK_adj_quantity CHECK (quantity <> 0)
);
GO

CREATE INDEX IX_adj_issue ON stock_adjustments (issue_id);
GO

/* ============================================================================
   issue_stock — how many copies of each issue are on the shelf.

   Defined once, here, so every screen and report gets the same answer. Query it
   like a table:

       SELECT * FROM issue_stock WHERE issue_id = 12;
   ============================================================================ */
CREATE VIEW issue_stock AS
SELECT
    i.id AS issue_id,
      ISNULL((SELECT SUM(si.quantity)
              FROM shipment_items si
              WHERE si.issue_id = i.id), 0)
    - ISNULL((SELECT SUM(pi.quantity)
              FROM package_items pi
              JOIN packages p ON p.id = pi.package_id
              WHERE pi.issue_id = i.id
                AND p.status <> 'cancelled'), 0)
    + ISNULL((SELECT SUM(a.quantity)
              FROM stock_adjustments a
              WHERE a.issue_id = i.id), 0)
    AS on_hand
FROM publication_issues i;
GO

/* ============================================================================
   Create the first administrator with:  npm run create-admin
   ============================================================================ */
