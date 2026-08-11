/* ============================================================================
   SilverLiterature — Database Schema (Microsoft SQL Server)
   ============================================================================
   Target: SQL Server 2019+ or Azure SQL Database.

   How to run:
     - Open this file in SQL Server Management Studio (SSMS) or Azure Data
       Studio, connect to your server, and execute the whole script (F5).
     - Or from the command line:  sqlcmd -S <server> -d <database> -i db/schema.sql
     - The "GO" statements below are batch separators understood by SSMS /
       Azure Data Studio / sqlcmd. They are NOT valid T-SQL you can send
       through a raw driver query (e.g. Node's `mssql` package) — that's
       fine, this file is meant to be run once, by hand, through a SQL
       client tool, not executed by the application itself.

   Design note (deviation from docs/03_Database_Design.md):
     The documentation set under /docs currently describes this schema for
     MySQL 8. This file is the same normalized design, translated to T-SQL,
     per a direct decision to use SQL Server instead. The docs (01, 03, 10,
     and Junior_Engineer 02/05) still describe MySQL and need a follow-up
     pass to match this file — flagged here so it isn't forgotten, not
     re-litigated in every comment below.

   Translation notes from the MySQL design:
     - AUTO_INCREMENT            -> IDENTITY(1,1)
     - VARCHAR                   -> NVARCHAR (Unicode-safe: this project's
                                    motivating use case includes Greek text,
                                    and NVARCHAR stores it correctly regardless
                                    of server collation; VARCHAR would not)
     - BOOLEAN                   -> BIT
     - ENUM(...)                 -> NVARCHAR + CHECK (col IN (...))
     - JSON column type          -> NVARCHAR(MAX) + CHECK (ISJSON(col) = 1)
                                    (SQL Server has JSON functions but no
                                    native JSON column type)
     - UNSIGNED integer types    -> dropped; SQL Server has no unsigned
                                    integer types (values are kept positive
                                    via CHECK constraints where it matters)
     - ON DELETE RESTRICT        -> omitted (SQL Server's default, NO ACTION,
                                    is the same behavior: blocks the delete
                                    if dependent rows exist)
     - MySQL generated-column +
       unique-index trick for
       "one active standing order
       per household/publication" -> a SQL Server *filtered unique index*
                                    (`CREATE UNIQUE INDEX ... WHERE ...`),
                                    which expresses the same rule more
                                    directly than the MySQL workaround did.

   `updated_at` convention:
     MySQL's "ON UPDATE CURRENT_TIMESTAMP" has no SQL Server equivalent. The
     obvious substitute is an AFTER UPDATE trigger per table, but triggers
     carry a trap: SQL Server refuses an OUTPUT clause without INTO on any
     table that has one, so ordinary "insert this row and give me its new id"
     queries start failing with an error that does not mention triggers at
     all. Rather than pay that cost invisibly, application code sets
     `updated_at = SYSUTCDATETIME()` explicitly in every UPDATE. It is one
     more line per statement, and it is visible in the query you are reading
     instead of hidden in a trigger you have to know to go looking for.

   Tables are created in dependency order (parents before children).
   ========================================================================= */

-- ---------------------------------------------------------------------------
-- congregations — tenant root (future multi-congregation support)
-- ---------------------------------------------------------------------------
CREATE TABLE congregations (
    id            INT IDENTITY(1,1) PRIMARY KEY,
    name          NVARCHAR(150) NOT NULL,
    timezone      NVARCHAR(64)  NOT NULL DEFAULT 'UTC',
    is_active     BIT           NOT NULL DEFAULT 1,
    created_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
GO

-- ---------------------------------------------------------------------------
-- roles — RBAC roles
-- ---------------------------------------------------------------------------
CREATE TABLE roles (
    id            TINYINT IDENTITY(1,1) PRIMARY KEY,
    name          NVARCHAR(30)  NOT NULL,
    description   NVARCHAR(255) NULL,
    CONSTRAINT UQ_roles_name UNIQUE (name)
);
GO

-- ---------------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                      INT IDENTITY(1,1) PRIMARY KEY,
    congregation_id         INT NOT NULL,
    role_id                 TINYINT NOT NULL,
    username                NVARCHAR(50)  NOT NULL,
    email                   NVARCHAR(255) NULL,
    password_hash           CHAR(60)      NOT NULL, -- bcrypt, cost factor 12
    full_name               NVARCHAR(150) NOT NULL,
    is_active               BIT NOT NULL DEFAULT 1,
    failed_login_attempts   SMALLINT NOT NULL DEFAULT 0,
    locked_until            DATETIME2 NULL,
    last_login_at           DATETIME2 NULL,
    created_at              DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at              DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    deleted_at              DATETIME2 NULL,
    CONSTRAINT FK_users_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT FK_users_role FOREIGN KEY (role_id) REFERENCES roles(id),
    CONSTRAINT UQ_users_username UNIQUE (username),
    CONSTRAINT UQ_users_email UNIQUE (email)
);
GO

-- ---------------------------------------------------------------------------
-- sessions — server-side session store (see src/db/sessionStore.js)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
    session_id  NVARCHAR(128) NOT NULL PRIMARY KEY,
    expires     DATETIME2 NOT NULL,
    data        NVARCHAR(MAX) NULL,
    user_id     INT NULL,
    CONSTRAINT FK_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
GO

-- Supports the expiry sweep and "sign out every session for this user".
CREATE INDEX IX_sessions_expires ON sessions (expires);
GO
CREATE INDEX IX_sessions_user ON sessions (user_id);
GO

-- ---------------------------------------------------------------------------
-- households
-- ---------------------------------------------------------------------------
CREATE TABLE households (
    id                INT IDENTITY(1,1) PRIMARY KEY,
    congregation_id   INT NOT NULL,
    household_name    NVARCHAR(150) NOT NULL,
    address_line1     NVARCHAR(150) NULL,
    address_line2     NVARCHAR(150) NULL,
    city              NVARCHAR(100) NULL,
    state_province    NVARCHAR(100) NULL,
    postal_code       NVARCHAR(20)  NULL,
    phone             NVARCHAR(30)  NULL,
    notes             NVARCHAR(MAX) NULL,
    is_active         BIT NOT NULL DEFAULT 1,
    created_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    deleted_at        DATETIME2 NULL,
    CONSTRAINT FK_households_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id)
);
GO

CREATE INDEX IX_households_congregation ON households (congregation_id, is_active);
GO

-- ---------------------------------------------------------------------------
-- publishers
-- ---------------------------------------------------------------------------
CREATE TABLE publishers (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    household_id   INT NOT NULL,
    user_id        INT NULL, -- future: self-service login
    first_name     NVARCHAR(100) NOT NULL,
    last_name      NVARCHAR(100) NOT NULL,
    is_active      BIT NOT NULL DEFAULT 1,
    notes          NVARCHAR(255) NULL,
    created_at     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    deleted_at     DATETIME2 NULL,
    CONSTRAINT FK_publishers_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT FK_publishers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
GO

CREATE INDEX IX_publishers_household ON publishers (household_id);
GO

-- ---------------------------------------------------------------------------
-- languages
-- ---------------------------------------------------------------------------
CREATE TABLE languages (
    id     SMALLINT IDENTITY(1,1) PRIMARY KEY,
    code   NVARCHAR(10) NOT NULL,
    name   NVARCHAR(60) NOT NULL,
    CONSTRAINT UQ_languages_code UNIQUE (code)
);
GO

-- ---------------------------------------------------------------------------
-- publication_types
-- ---------------------------------------------------------------------------
CREATE TABLE publication_types (
    id     SMALLINT IDENTITY(1,1) PRIMARY KEY,
    name   NVARCHAR(60) NOT NULL,
    CONSTRAINT UQ_publication_types_name UNIQUE (name)
);
GO

-- ---------------------------------------------------------------------------
-- publications
-- ---------------------------------------------------------------------------
CREATE TABLE publications (
    id                   INT IDENTITY(1,1) PRIMARY KEY,
    publication_type_id  SMALLINT NOT NULL,
    language_id          SMALLINT NOT NULL,
    title                NVARCHAR(150) NOT NULL,
    code                 NVARCHAR(30) NULL,
    is_periodical        BIT NOT NULL DEFAULT 0,
    cover_image_path     NVARCHAR(255) NULL,
    is_active            BIT NOT NULL DEFAULT 1,
    created_at           DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at           DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    deleted_at           DATETIME2 NULL,
    CONSTRAINT FK_publications_type FOREIGN KEY (publication_type_id) REFERENCES publication_types(id),
    CONSTRAINT FK_publications_language FOREIGN KEY (language_id) REFERENCES languages(id),
    CONSTRAINT UQ_publications_title_language UNIQUE (title, language_id)
);
GO

-- ---------------------------------------------------------------------------
-- publication_issues
-- (non-periodical publications get exactly one synthetic issue_code
--  'STANDARD' — see docs/02_Business_Requirements.md)
-- ---------------------------------------------------------------------------
CREATE TABLE publication_issues (
    id                 INT IDENTITY(1,1) PRIMARY KEY,
    publication_id     INT NOT NULL,
    issue_code         NVARCHAR(20)  NOT NULL,
    issue_label        NVARCHAR(100) NOT NULL,
    sort_order         INT NOT NULL,
    created_at         DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT UQ_issues_publication_code UNIQUE (publication_id, issue_code)
);
GO

-- The next-issue resolution algorithm depends on finding the lowest sort_order
-- issue for a publication without scanning the table.
CREATE INDEX IX_issues_publication_sort ON publication_issues (publication_id, sort_order);
GO

-- ---------------------------------------------------------------------------
-- standing_orders
-- ---------------------------------------------------------------------------
CREATE TABLE standing_orders (
    id                     INT IDENTITY(1,1) PRIMARY KEY,
    household_id           INT NOT NULL,
    publication_id         INT NOT NULL,
    quantity               SMALLINT NOT NULL DEFAULT 1,
    is_active              BIT NOT NULL DEFAULT 1,
    start_date             DATE NOT NULL DEFAULT (CAST(SYSUTCDATETIME() AS DATE)),
    end_date               DATE NULL,
    notes                  NVARCHAR(255) NULL,
    created_at             DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at             DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    deleted_at             DATETIME2 NULL,
    CONSTRAINT FK_standing_orders_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT FK_standing_orders_publication FOREIGN KEY (publication_id) REFERENCES publications(id),
    CONSTRAINT CK_standing_orders_quantity CHECK (quantity > 0)
);
GO

-- Enforces "at most one active, non-deleted standing order per
-- household+publication" in the database itself. An application-level check
-- alone would race: two simultaneous requests could both find nothing and both
-- insert. Historical and deactivated rows are excluded by the WHERE clause, so
-- any number of those may coexist.
CREATE UNIQUE INDEX UQ_standing_orders_active
    ON standing_orders (household_id, publication_id)
    WHERE is_active = 1 AND deleted_at IS NULL;
GO

-- ---------------------------------------------------------------------------
-- shipments
-- ---------------------------------------------------------------------------
CREATE TABLE shipments (
    id                   INT IDENTITY(1,1) PRIMARY KEY,
    congregation_id      INT NOT NULL,
    received_date        DATE NOT NULL,
    reference_number     NVARCHAR(50) NULL,
    notes                NVARCHAR(MAX) NULL,
    received_by_user_id  INT NOT NULL,
    created_at           DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_shipments_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT FK_shipments_user FOREIGN KEY (received_by_user_id) REFERENCES users(id)
);
GO

CREATE INDEX IX_shipments_date ON shipments (congregation_id, received_date);
GO

-- ---------------------------------------------------------------------------
-- shipment_items
-- ---------------------------------------------------------------------------
CREATE TABLE shipment_items (
    id                     BIGINT IDENTITY(1,1) PRIMARY KEY,
    shipment_id            INT NOT NULL,
    publication_issue_id   INT NOT NULL,
    quantity               SMALLINT NOT NULL,
    created_at             DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_shipment_items_shipment FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,
    CONSTRAINT FK_shipment_items_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id),
    CONSTRAINT CK_shipment_items_quantity CHECK (quantity > 0),
    CONSTRAINT UQ_shipment_items UNIQUE (shipment_id, publication_issue_id)
);
GO

CREATE INDEX IX_shipment_items_issue ON shipment_items (publication_issue_id);
GO

-- ---------------------------------------------------------------------------
-- packages
-- ---------------------------------------------------------------------------
CREATE TABLE packages (
    id                       INT IDENTITY(1,1) PRIMARY KEY,
    household_id             INT NOT NULL,
    status                   NVARCHAR(20) NOT NULL DEFAULT 'prepared',
    prepared_by_user_id      INT NOT NULL,
    prepared_at              DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    delivery_attempted_at    DATETIME2 NULL,
    delivered_at             DATETIME2 NULL,
    failure_reason           NVARCHAR(255) NULL,
    notes                    NVARCHAR(255) NULL,
    created_at               DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at               DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_packages_household FOREIGN KEY (household_id) REFERENCES households(id),
    CONSTRAINT FK_packages_user FOREIGN KEY (prepared_by_user_id) REFERENCES users(id),
    CONSTRAINT CK_packages_status CHECK (status IN ('prepared','delivery_attempted','delivered','delivery_failed','cancelled'))
);
GO

CREATE INDEX IX_packages_household_status ON packages (household_id, status);
GO

-- ---------------------------------------------------------------------------
-- package_items
-- ---------------------------------------------------------------------------
CREATE TABLE package_items (
    id                      BIGINT IDENTITY(1,1) PRIMARY KEY,
    package_id              INT NOT NULL,
    publication_issue_id    INT NOT NULL,
    standing_order_id       INT NULL,
    quantity                SMALLINT NOT NULL,
    created_at              DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_package_items_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
    CONSTRAINT FK_package_items_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id),
    CONSTRAINT FK_package_items_standing_order FOREIGN KEY (standing_order_id) REFERENCES standing_orders(id),
    CONSTRAINT CK_package_items_quantity CHECK (quantity > 0),
    CONSTRAINT UQ_package_items UNIQUE (package_id, publication_issue_id)
);
GO

-- The next-issue algorithm asks "has this household already been given this
-- issue?" on every package preparation, which reads this index.
CREATE INDEX IX_package_items_issue ON package_items (publication_issue_id);
GO

-- ---------------------------------------------------------------------------
-- inventory_transactions — the immutable ledger.
-- No application code path ever issues UPDATE or DELETE against this table;
-- corrections are recorded as new, opposite transactions.
-- ---------------------------------------------------------------------------
CREATE TABLE inventory_transactions (
    id                     BIGINT IDENTITY(1,1) PRIMARY KEY,
    congregation_id        INT NOT NULL,
    publication_issue_id   INT NOT NULL,
    transaction_type       NVARCHAR(20) NOT NULL,
    quantity_delta         INT NOT NULL, -- signed; see docs/03_Database_Design.md sign-convention table
    reference_type         NVARCHAR(20) NOT NULL,
    reference_id           BIGINT NULL, -- polymorphic; paired with reference_type, not an FK
    created_by_user_id     INT NOT NULL,
    notes                  NVARCHAR(255) NULL,
    created_at             DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_txn_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT FK_txn_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id),
    CONSTRAINT FK_txn_user FOREIGN KEY (created_by_user_id) REFERENCES users(id),
    CONSTRAINT CK_txn_type CHECK (transaction_type IN (
        'shipment_received','package_prepared','package_cancelled',
        'package_delivered','inventory_adjustment','damaged','returned')),
    CONSTRAINT CK_txn_reference_type CHECK (reference_type IN (
        'shipment_item','package_item','adjustment','manual'))
);
GO

-- Current stock is SUM(quantity_delta) for one issue, so this index carries
-- both the stock calculation and time-ranged reporting.
CREATE INDEX IX_txn_issue_created ON inventory_transactions (publication_issue_id, created_at);
GO

-- ---------------------------------------------------------------------------
-- audit_log
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
    id                BIGINT IDENTITY(1,1) PRIMARY KEY,
    congregation_id   INT NULL,
    user_id           INT NULL,
    action            NVARCHAR(50) NOT NULL,
    entity_type       NVARCHAR(50) NOT NULL,
    entity_id         INT NULL,
    before_data       NVARCHAR(MAX) NULL,
    after_data        NVARCHAR(MAX) NULL,
    ip_address        NVARCHAR(45) NULL,
    user_agent        NVARCHAR(255) NULL,
    created_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_audit_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT FK_audit_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT CK_audit_before_json CHECK (before_data IS NULL OR ISJSON(before_data) = 1),
    CONSTRAINT CK_audit_after_json CHECK (after_data IS NULL OR ISJSON(after_data) = 1)
);
GO

CREATE INDEX IX_audit_entity ON audit_log (entity_type, entity_id);
GO
CREATE INDEX IX_audit_user_created ON audit_log (user_id, created_at);
GO

-- ---------------------------------------------------------------------------
-- application_settings
-- ---------------------------------------------------------------------------
CREATE TABLE application_settings (
    id                SMALLINT IDENTITY(1,1) PRIMARY KEY,
    congregation_id   INT NOT NULL,
    setting_key       NVARCHAR(100) NOT NULL,
    setting_value     NVARCHAR(500) NULL,
    updated_at        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_settings_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT UQ_settings_key UNIQUE (congregation_id, setting_key)
);
GO

/* ============================================================================
   Seed data — the minimum needed before the application can do anything.
   Create the first administrator with:  npm run create-admin
   ========================================================================= */

INSERT INTO roles (name, description) VALUES
    ('admin', 'Full administrative access: users, settings, all reports'),
    ('assistant', 'Literature assistant: shipments, standing orders, packages'),
    ('publisher', 'Reserved for future self-service publisher accounts');
GO

INSERT INTO congregations (name) VALUES ('Default Congregation');
GO
