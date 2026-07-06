# 03 — Database Design

## Purpose

Define the full normalized MySQL 8 schema: every table, column, constraint, index, and cascading rule, along with the rationale for non-obvious design choices. This is the authoritative schema reference — implementation migrations must match this document exactly, and this document must be updated in the same PR as any schema-changing migration.

## Scope

Covers table definitions, relationships, indexing strategy, soft-delete strategy, and the migration mechanism. Business meaning of these tables is defined in [02_Business_Requirements.md](02_Business_Requirements.md) and is not repeated here.

## Assumptions

- MySQL 8.0+ (uses generated/virtual columns, `CHECK` constraint enforcement, and `utf8mb4`).
- All tables use `InnoDB` (required for foreign keys and transactions).
- All tables use `utf8mb4` / `utf8mb4_0900_ai_ci` (correct handling of non-Latin scripts — Greek, in the motivating example — and emoji-safe, though emoji are not an expected use case).
- All timestamps are stored in UTC; presentation-layer conversion, if ever needed, happens in the view layer.

## Entity-Relationship Diagram

```mermaid
erDiagram
    CONGREGATIONS ||--o{ USERS : employs
    CONGREGATIONS ||--o{ HOUSEHOLDS : has
    CONGREGATIONS ||--o{ SHIPMENTS : receives
    CONGREGATIONS ||--o{ APPLICATION_SETTINGS : configures
    ROLES ||--o{ USERS : grants

    HOUSEHOLDS ||--o{ PUBLISHERS : contains
    HOUSEHOLDS ||--o{ STANDING_ORDERS : places
    HOUSEHOLDS ||--o{ PACKAGES : receives
    USERS ||--o{ PUBLISHERS : "linked account (future)"

    LANGUAGES ||--o{ PUBLICATIONS : "written in"
    PUBLICATION_TYPES ||--o{ PUBLICATIONS : categorizes
    PUBLICATIONS ||--o{ PUBLICATION_ISSUES : "issued as"
    PUBLICATIONS ||--o{ STANDING_ORDERS : "ordered as"

    SHIPMENTS ||--o{ SHIPMENT_ITEMS : contains
    PUBLICATION_ISSUES ||--o{ SHIPMENT_ITEMS : "received as"

    PACKAGES ||--o{ PACKAGE_ITEMS : contains
    PUBLICATION_ISSUES ||--o{ PACKAGE_ITEMS : "distributed as"
    STANDING_ORDERS ||--o{ PACKAGE_ITEMS : originates

    PUBLICATION_ISSUES ||--o{ INVENTORY_TRANSACTIONS : ledger
    USERS ||--o{ INVENTORY_TRANSACTIONS : records
    USERS ||--o{ AUDIT_LOG : performs
    USERS ||--o{ SESSIONS : "authenticates"
```

## Table Reference

Each table below is listed with its full column definition. Standard audit columns (`created_at`, `updated_at`) use `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP` (and `ON UPDATE CURRENT_TIMESTAMP` for `updated_at`) unless otherwise noted.

### `congregations`

Tenant root. See [Design Decision: Multi-Congregation Readiness](#design-decision-multi-congregation-readiness-now-not-later).

```sql
CREATE TABLE congregations (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(150) NOT NULL,
    timezone      VARCHAR(64)  NOT NULL DEFAULT 'UTC',
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `roles`

```sql
CREATE TABLE roles (
    id            TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(30)  NOT NULL UNIQUE,
    description   VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed data (part of the migration, not application code):
INSERT INTO roles (name, description) VALUES
    ('admin', 'Full administrative access: users, settings, all reports'),
    ('assistant', 'Literature assistant: shipments, standing orders, packages'),
    ('publisher', 'Reserved for future self-service publisher accounts');
```

### `users`

```sql
CREATE TABLE users (
    id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id         INT UNSIGNED NOT NULL,
    role_id                 TINYINT UNSIGNED NOT NULL,
    username                VARCHAR(50)  NOT NULL,
    email                   VARCHAR(255) NULL,
    password_hash           CHAR(60)     NOT NULL,           -- bcrypt, cost factor 12
    full_name               VARCHAR(150) NOT NULL,
    is_active               BOOLEAN      NOT NULL DEFAULT TRUE,
    failed_login_attempts   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    locked_until            DATETIME     NULL,
    last_login_at           DATETIME     NULL,
    created_at              TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at                TIMESTAMP    NULL,
    CONSTRAINT fk_users_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id),
    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT uq_users_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

`failed_login_attempts` and `locked_until` back the brute-force protection described in [06_Security.md](06_Security.md).

### `sessions`

Managed by the `express-mysql-session` library. Its schema is vendored as a migration (rather than hand-designed) so it can be reviewed like any other change, but its column set follows the library's expected shape:

```sql
CREATE TABLE sessions (
    session_id  VARCHAR(128) NOT NULL PRIMARY KEY,
    expires     INT UNSIGNED NOT NULL,
    data        MEDIUMTEXT,
    user_id     INT UNSIGNED NULL,
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

`user_id` is an application-added column (populated after login) purely to allow "invalidate all sessions for user X" administrative actions; the library does not require it.

### `households`

```sql
CREATE TABLE households (
    id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id   INT UNSIGNED NOT NULL,
    household_name    VARCHAR(150) NOT NULL,
    address_line1     VARCHAR(150) NULL,
    address_line2     VARCHAR(150) NULL,
    city              VARCHAR(100) NULL,
    state_province    VARCHAR(100) NULL,
    postal_code       VARCHAR(20)  NULL,
    phone             VARCHAR(30)  NULL,
    notes             TEXT NULL,
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at        TIMESTAMP NULL,
    CONSTRAINT fk_households_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    INDEX idx_households_congregation (congregation_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `publishers`

```sql
CREATE TABLE publishers (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    household_id   INT UNSIGNED NOT NULL,
    user_id        INT UNSIGNED NULL,          -- future: self-service login
    first_name     VARCHAR(100) NOT NULL,
    last_name      VARCHAR(100) NOT NULL,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    notes          VARCHAR(255) NULL,
    created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at     TIMESTAMP NULL,
    CONSTRAINT fk_publishers_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT fk_publishers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_publishers_household (household_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `languages`

```sql
CREATE TABLE languages (
    id     SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code   VARCHAR(10) NOT NULL UNIQUE,   -- e.g. 'en', 'el'
    name   VARCHAR(60) NOT NULL           -- e.g. 'English', 'Greek'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `publication_types`

```sql
CREATE TABLE publication_types (
    id     SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name   VARCHAR(60) NOT NULL UNIQUE   -- e.g. 'Watchtower Study Edition', 'Meeting Workbook', 'Brochure', 'Book', 'Tract'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `publications`

```sql
CREATE TABLE publications (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    publication_type_id  SMALLINT UNSIGNED NOT NULL,
    language_id          SMALLINT UNSIGNED NOT NULL,
    title                VARCHAR(150) NOT NULL,
    code                 VARCHAR(30) NULL,          -- short symbol, e.g. 'wp', 'mwb'
    is_periodical        BOOLEAN NOT NULL DEFAULT FALSE,
    cover_image_path     VARCHAR(255) NULL,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at           TIMESTAMP NULL,
    CONSTRAINT fk_publications_type FOREIGN KEY (publication_type_id) REFERENCES publication_types(id),
    CONSTRAINT fk_publications_language FOREIGN KEY (language_id) REFERENCES languages(id),
    CONSTRAINT uq_publications_title_language UNIQUE (title, language_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `publication_issues`

```sql
CREATE TABLE publication_issues (
    id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    publication_id     INT UNSIGNED NOT NULL,
    issue_code         VARCHAR(20)  NOT NULL,   -- '2026-08' for periodicals, 'STANDARD' otherwise
    issue_label        VARCHAR(100) NOT NULL,   -- 'August 2026', or the publication title for non-periodicals
    sort_order         INT NOT NULL,            -- e.g. 202608; fixed at 0 for the STANDARD issue
    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_issues_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE CASCADE,
    CONSTRAINT uq_issues_publication_code UNIQUE (publication_id, issue_code),
    INDEX idx_issues_publication_sort (publication_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

**Design decision — synthetic `STANDARD` issue**: When a non-periodical publication is created, the service layer automatically inserts one `publication_issues` row with `issue_code = 'STANDARD'`, `sort_order = 0`. This means `shipment_items`, `package_items`, and `inventory_transactions` never need a nullable "or publication_id directly" alternative path — every one of them always points at a `publication_issue_id`. See [02_Business_Requirements.md](02_Business_Requirements.md#publications-and-issues).

### `standing_orders`

```sql
CREATE TABLE standing_orders (
    id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    household_id           INT UNSIGNED NOT NULL,
    publication_id         INT UNSIGNED NOT NULL,
    quantity               SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    is_active              BOOLEAN NOT NULL DEFAULT TRUE,
    start_date             DATE NOT NULL DEFAULT (CURRENT_DATE),
    end_date               DATE NULL,
    notes                  VARCHAR(255) NULL,
    created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at             TIMESTAMP NULL,
    -- Generated column: NULL whenever the order is not "live", so the unique
    -- index below only ever constrains genuinely active rows (MySQL treats
    -- NULL as distinct in a unique index, so many inactive/historical rows
    -- for the same household+publication are allowed).
    active_publication_id  INT UNSIGNED GENERATED ALWAYS AS (
                               CASE WHEN is_active = TRUE AND deleted_at IS NULL
                                    THEN publication_id ELSE NULL END
                           ) STORED,
    CONSTRAINT fk_standing_orders_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT fk_standing_orders_publication FOREIGN KEY (publication_id) REFERENCES publications(id) ON DELETE RESTRICT,
    CONSTRAINT chk_standing_orders_quantity CHECK (quantity > 0),
    CONSTRAINT uq_standing_orders_active UNIQUE (household_id, active_publication_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

**Design decision — enforcing "at most one active standing order per publication" in the database, not just in the service layer**: a hand-maintained boolean plus an application-level check is a race condition waiting to happen under concurrent requests. The generated column + unique index makes the invariant impossible to violate even under concurrent writes, at the cost of one slightly unusual column that must be explained here for future maintainers.

### `shipments`

```sql
CREATE TABLE shipments (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id      INT UNSIGNED NOT NULL,
    received_date        DATE NOT NULL,
    reference_number     VARCHAR(50) NULL,
    notes                TEXT NULL,
    received_by_user_id  INT UNSIGNED NOT NULL,
    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_shipments_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT fk_shipments_user FOREIGN KEY (received_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    INDEX idx_shipments_date (congregation_id, received_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `shipment_items`

```sql
CREATE TABLE shipment_items (
    id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    shipment_id            INT UNSIGNED NOT NULL,
    publication_issue_id   INT UNSIGNED NOT NULL,
    quantity               SMALLINT UNSIGNED NOT NULL,
    created_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_shipment_items_shipment FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,
    CONSTRAINT fk_shipment_items_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id) ON DELETE RESTRICT,
    CONSTRAINT chk_shipment_items_quantity CHECK (quantity > 0),
    CONSTRAINT uq_shipment_items UNIQUE (shipment_id, publication_issue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `packages`

```sql
CREATE TABLE packages (
    id                       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    household_id             INT UNSIGNED NOT NULL,
    status                   ENUM('prepared','delivery_attempted','delivered','delivery_failed','cancelled')
                             NOT NULL DEFAULT 'prepared',
    prepared_by_user_id       INT UNSIGNED NOT NULL,
    prepared_at               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    delivery_attempted_at     DATETIME NULL,
    delivered_at              DATETIME NULL,
    failure_reason            VARCHAR(255) NULL,
    notes                     VARCHAR(255) NULL,
    created_at                 TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_packages_household FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE RESTRICT,
    CONSTRAINT fk_packages_user FOREIGN KEY (prepared_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    INDEX idx_packages_household_status (household_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `package_items`

```sql
CREATE TABLE package_items (
    id                      BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    package_id              INT UNSIGNED NOT NULL,
    publication_issue_id     INT UNSIGNED NOT NULL,
    standing_order_id         INT UNSIGNED NULL,
    quantity                  SMALLINT UNSIGNED NOT NULL,
    created_at                 TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_package_items_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE,
    CONSTRAINT fk_package_items_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id) ON DELETE RESTRICT,
    CONSTRAINT fk_package_items_standing_order FOREIGN KEY (standing_order_id) REFERENCES standing_orders(id) ON DELETE SET NULL,
    CONSTRAINT chk_package_items_quantity CHECK (quantity > 0),
    CONSTRAINT uq_package_items UNIQUE (package_id, publication_issue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `inventory_transactions`

The immutable ledger. **No `UPDATE` or `DELETE` statement is ever issued against this table by application code** — corrections are new rows (`inventory_adjustment`), never edits.

```sql
CREATE TABLE inventory_transactions (
    id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id         INT UNSIGNED NOT NULL,
    publication_issue_id     INT UNSIGNED NOT NULL,
    transaction_type          ENUM('shipment_received','package_prepared','package_cancelled',
                                    'package_delivered','inventory_adjustment','damaged','returned')
                              NOT NULL,
    quantity_delta             INT NOT NULL,   -- signed; see sign convention table below
    reference_type              ENUM('shipment_item','package_item','adjustment','manual') NOT NULL,
    reference_id                 BIGINT UNSIGNED NULL,  -- polymorphic; paired with reference_type, not an FK
    created_by_user_id            INT UNSIGNED NOT NULL,
    notes                          VARCHAR(255) NULL,
    created_at                     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_txn_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT fk_txn_issue FOREIGN KEY (publication_issue_id) REFERENCES publication_issues(id) ON DELETE RESTRICT,
    CONSTRAINT fk_txn_user FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    INDEX idx_txn_issue_created (publication_issue_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

**Sign convention** (enforced by the service layer, not by a DB constraint, since the correct sign depends on transaction type):

| `transaction_type` | Sign | Meaning |
|---|---|---|
| `shipment_received` | + | Stock arrived |
| `package_prepared` | − | Stock reserved/removed for a household's package |
| `package_cancelled` | + | A prepared package was abandoned; stock returned to available |
| `package_delivered` | 0 | Records the terminal delivery event for reporting; no stock movement (already removed at `package_prepared`) |
| `inventory_adjustment` | ± | Manual correction (e.g., recount) |
| `damaged` | − | Stock removed due to damage |
| `returned` | + | Stock returned to inventory |

`reference_id` is polymorphic (points at a `shipment_items.id` or `package_items.id` depending on `reference_type`) and is intentionally **not** a foreign key, since MySQL cannot express a conditional FK target — integrity here is the responsibility of the service layer that writes these rows (a single `inventoryLedger.service.js`, per [01_System_Architecture.md](01_System_Architecture.md), is the only code path allowed to insert into this table).

### `audit_log`

```sql
CREATE TABLE audit_log (
    id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id    INT UNSIGNED NULL,
    user_id             INT UNSIGNED NULL,
    action               VARCHAR(50) NOT NULL,     -- e.g. 'household.create', 'package.status_change'
    entity_type           VARCHAR(50) NOT NULL,
    entity_id              INT UNSIGNED NULL,
    before_data              JSON NULL,
    after_data                JSON NULL,
    ip_address                 VARCHAR(45) NULL,
    user_agent                  VARCHAR(255) NULL,
    created_at                   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_audit_entity (entity_type, entity_id),
    INDEX idx_audit_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `application_settings`

```sql
CREATE TABLE application_settings (
    id                SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    congregation_id    INT UNSIGNED NOT NULL,
    setting_key         VARCHAR(100) NOT NULL,
    setting_value        VARCHAR(500) NULL,
    updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_settings_congregation FOREIGN KEY (congregation_id) REFERENCES congregations(id),
    CONSTRAINT uq_settings_key UNIQUE (congregation_id, setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### `schema_migrations`

Bookkeeping table for the migration runner (see [Migration Strategy](#migration-strategy)), not part of the application's business schema.

```sql
CREATE TABLE schema_migrations (
    version      VARCHAR(20) PRIMARY KEY,
    name         VARCHAR(150) NOT NULL,
    applied_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

## Cascading Rules Summary

| Parent | Child | On Delete | Rationale |
|---|---|---|---|
| `households` | `publishers` | CASCADE | A publisher cannot exist without its household. |
| `users` | `publishers.user_id` | SET NULL | Losing the future self-service login link shouldn't remove the publisher record. |
| `publications` | `publication_issues` | CASCADE | An issue cannot exist without its publication. |
| `households` | `standing_orders` | CASCADE | A standing order cannot exist without its household. |
| `publications` | `standing_orders` | RESTRICT | A publication with active/historical standing orders cannot be deleted outright — deactivate it instead. |
| `shipments` | `shipment_items` | CASCADE | Line items belong entirely to their shipment. |
| `publication_issues` | `shipment_items` / `package_items` / `inventory_transactions` | RESTRICT | Once an issue has any transactional history, it cannot be deleted — this is the core "never lose the audit trail" guarantee. |
| `households` | `packages` | RESTRICT | A household's package history must survive; deactivate the household instead of deleting it. |
| `packages` | `package_items` | CASCADE | Line items belong entirely to their package. |
| `standing_orders` | `package_items.standing_order_id` | SET NULL | Historical package items should not disappear if the originating standing order is later removed. |
| `users` | `shipments.received_by_user_id`, `packages.prepared_by_user_id`, `inventory_transactions.created_by_user_id` | RESTRICT | Preserves attribution; users are soft-deleted (`deleted_at`), never hard-deleted, so this should never actually block in practice. |
| `users` | `audit_log.user_id` | SET NULL | Audit entries for system-initiated actions may have no user; preserved even if a user is later removed. |

## Soft Delete Strategy

- **Soft-deleted (`deleted_at TIMESTAMP NULL`)**: `users`, `households`, `publishers`, `publications`, `standing_orders`. These are master-data/reference tables where "this record shouldn't show up in new work anymore" is a real, common operation, and where "undo" needs to be possible.
- **Never deleted**: `shipments`, `shipment_items`, `packages`, `package_items`, `inventory_transactions`, `audit_log`. These are transactional/historical records. Mistakes are corrected by recording a new, opposite transaction (e.g., an `inventory_adjustment`), never by deleting or editing history — this is the mechanism that makes the audit trail trustworthy.
- All repositories exclude soft-deleted rows by default (`WHERE deleted_at IS NULL`), with an explicit opt-in parameter for admin/history views that need to see everything.

## Indexing Strategy

- Every foreign key has a covering index (either its own or as the leading column of a composite index) to keep join and cascade-check performance predictable as tables grow.
- `publication_issues (publication_id, sort_order)` is the index the next-issue resolution algorithm depends on — it must be able to find "lowest `sort_order` issue for this publication" without a table scan.
- `inventory_transactions (publication_issue_id, created_at)` supports both "current stock for issue X" (`SUM` over a small row set) and time-ranged reports.
- `audit_log (entity_type, entity_id)` supports "show me the history of this specific record," the most common audit query.

## Migration Strategy

Migrations are plain, numbered `.sql` files in `src/db/migrations/`, named `NNN_description.sql` (e.g., `001_create_congregations.sql`). A ~100-line runner (`src/db/migrate.js`) applies any files whose version isn't yet present in `schema_migrations`, in ascending numeric order, each inside its own transaction. There is no down-migration convention — corrections to an already-applied migration are made via a new forward migration, matching the same "never rewrite history" philosophy used for the transactional tables. See [10_Deployment.md](10_Deployment.md) for how migrations are run in each environment, and [Junior_Engineer/05_Database_Implementation.md](Junior_Engineer/05_Database_Implementation.md) for how to author one.

## Design Decision: Multi-Congregation Readiness Now, Not Later

The spec explicitly requires designing for future multi-congregation support without a later redesign. Rather than bolt on a `congregation_id` retroactively (a painful migration across every table, plus a data-backfill problem), the `congregations` table and `congregation_id` columns are part of the schema from the first migration. A single congregation row is seeded at setup time, and no UI for switching between congregations exists yet — the seam is purely structural. Activating true multi-congregation support later means: (1) adding a congregation-selection step to login, (2) adding `congregation_id` scoping to session data, and (3) ensuring every repository query filters by it — no table redesign required.

## Acceptance Criteria

- Every table has a primary key, and every relationship has an enforced foreign key (no "soft" application-only relationships between tables that could otherwise be constrained).
- Running the migration runner against an empty MySQL 8 database produces a schema matching this document exactly, in one pass, idempotently (re-running does nothing).
- No table other than `sessions` (library-managed) and the explicitly-listed "never deleted" tables permits an application code path to `DELETE` a row that has any dependent transactional history.

## Future Considerations

- Barcode/QR support ([11_Roadmap.md](11_Roadmap.md)) adds a nullable `barcode_value` column to `publication_issues` — additive, no redesign.
- A REST API layer requires no schema change; it is purely a new set of routes/controllers over the existing services.
- Partitioning `inventory_transactions` and `audit_log` by year could be considered if either table grows very large, but is not needed at the expected scale of a single congregation's literature counter.
