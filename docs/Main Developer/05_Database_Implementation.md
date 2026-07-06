# 05: Database Implementation

## Purpose

Explain how to write a migration and a repository method correctly, so schema changes stay consistent with [../03_Database_Design.md](../03_Database_Design.md) and never bypass the parameterized-query rule. Because SQL is new to you, this document builds it up from first principles before getting to the project-specific conventions.

## SQL From First Principles

A database organizes data into **tables**: think of a table as a spreadsheet with fixed column names, where every row has the same shape. `households` is a table; each row in it is one household, with columns like `id`, `household_name`, `city`.

The four basic operations you'll use constantly:

```sql
-- Read rows
SELECT id, household_name FROM households WHERE city = 'Springfield';

-- Add a row
INSERT INTO households (household_name, city) VALUES ('Smith Family', 'Springfield');

-- Change existing rows
UPDATE households SET city = 'Shelbyville' WHERE id = 42;

-- Remove rows (rare in this project — see "Soft Delete" below)
DELETE FROM households WHERE id = 42;
```

- `SELECT ... FROM <table> WHERE <condition>` reads rows matching the condition. Leaving out `WHERE` reads every row in the table (almost never what you want on a real table).
- `INSERT INTO <table> (<columns>) VALUES (<values>)` adds one new row.
- `UPDATE <table> SET <column> = <value> WHERE <condition>` changes existing rows — **always** double-check the `WHERE` clause; an `UPDATE` without one changes every row in the table.
- `DELETE FROM <table> WHERE <condition>` — same warning applies, doubly so.

### Primary Keys and Foreign Keys

> **New concept — primary key:** every table has one column (usually called `id`) that uniquely identifies each row — no two rows in the same table ever share the same `id`. It's how you refer to "this exact household" unambiguously from anywhere else in the system.

> **New concept — foreign key:** a column in one table that stores the primary key of a row in *another* table, creating a link between them. For example, `publishers.household_id` is a foreign key pointing at `households.id` — it's how the database knows which household a given publisher belongs to. MySQL can enforce this: it will refuse to insert a publisher whose `household_id` doesn't match any real household, and it will refuse to delete a household that still has publishers pointing at it (unless the relationship is configured to cascade — see [../03_Database_Design.md](../03_Database_Design.md#cascading-rules-summary) for exactly which tables cascade and which don't).

### JOIN — Combining Data From Multiple Tables

Most useful questions span more than one table. "Which issues has this household already received?" needs both `packages` (who) and `package_items` (what). A `JOIN` connects rows from two tables that share a matching value:

```sql
SELECT pi.issue_label, pkg.status
FROM package_items pkgi
JOIN packages pkg ON pkg.id = pkgi.package_id
JOIN publication_issues pi ON pi.id = pkgi.publication_issue_id
WHERE pkg.household_id = 42;
```

Read this as: "start from `package_items`, and for every row, also pull in the matching `packages` row (matched by `packages.id = package_items.package_id`) and the matching `publication_issues` row, then keep only the ones belonging to household 42." The short names (`pkgi`, `pkg`, `pi`) are just local nicknames (**aliases**) for each table, so the rest of the query doesn't have to repeat the full table name every time.

### Indexes

> **New concept — index:** a table can be searched by scanning every row (slow, once a table has thousands of rows) or by consulting an index — a structure MySQL maintains automatically that lets it jump straight to matching rows, much like a book's index lets you jump to a page instead of reading the whole book to find a topic. You don't write different SQL to use an index; MySQL uses one automatically when a query's `WHERE`/`JOIN` matches one. Indexes are declared when a table is created (see [../03_Database_Design.md](../03_Database_Design.md#indexing-strategy)) — as a rule of thumb, any column you frequently search or join on should have one.

### NULL and "does not exist"

SQL has a special value `NULL` meaning "no value here" — it's not zero, not an empty string, genuinely "nothing." Checking for it uses special syntax: `WHERE deleted_at IS NULL` (not `= NULL`, which never matches anything in SQL). You'll see this constantly, since [soft-deleted](#soft-delete-vs-hard-delete) rows are filtered out this way.

## Writing a Migration

> **New concept — migration** (recap from [01_Role.md](01_Role.md)): a numbered `.sql` file containing one schema change, applied once, in order, and never edited again afterward.

1. **Get sign-off first** if this is a new table/column not already described in [../03_Database_Design.md](../03_Database_Design.md) — see [01_Role.md](01_Role.md).
2. Create the next-numbered file in `src/db/migrations/`, e.g. `012_add_barcode_value_to_publication_issues.sql`. Numbers are zero-padded to three digits and strictly increasing — check the highest existing number first.
3. Write plain SQL. One logical change per migration (one new table, or one set of closely related column additions — not an unrelated grab-bag of changes).
4. Never edit a migration file that has already been merged to `main` — if it's wrong, write a new migration that corrects it (same principle as the transactional tables never being edited in place, see [../03_Database_Design.md](../03_Database_Design.md#soft-delete-strategy)).
5. Update [../03_Database_Design.md](../03_Database_Design.md) in the **same PR** — the doc and the migrations must never drift apart.

Example:

```sql
-- src/db/migrations/012_add_barcode_value_to_publication_issues.sql
ALTER TABLE publication_issues
  ADD COLUMN barcode_value VARCHAR(64) NULL AFTER issue_label,
  ADD UNIQUE INDEX uq_publication_issues_barcode (barcode_value);
```

`ALTER TABLE <table> ADD COLUMN <name> <type> <constraints>` changes an existing table's structure rather than its data. `VARCHAR(64) NULL` means "up to 64 characters of text, and it's allowed to be empty/unset." `ADD UNIQUE INDEX` both creates an index (see above) and tells MySQL to reject two rows having the same `barcode_value` — useful here since two different issues should never share a barcode.

6. Run it locally: `node src/db/migrate.js`, and confirm `schema_migrations` recorded the new version.

## Writing a Repository Method

- One file per table (or tightly-coupled pair): `src/models/<table-singular>.repository.js`.
- Every method takes plain arguments, returns plain objects/arrays, and never imports `express`.
- Every query uses `?` placeholders — see [03_Coding_Standards.md](03_Coding_Standards.md#sql-rules-non-negotiable).
- Methods that participate in a transaction accept a `conn` parameter (a connection checked out from the pool by the calling service — see [04_Backend_Implementation.md](04_Backend_Implementation.md)) rather than using the shared pool directly, so multiple repository calls can share one transaction.

```js
// models/publicationIssue.repository.js
async function findNextDueIssue(conn, { publicationId, householdId }) {
  const [rows] = await conn.query(
    `SELECT pi.*
     FROM publication_issues pi
     JOIN shipment_items si ON si.publication_issue_id = pi.id
     WHERE pi.publication_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM package_items pkgi
         JOIN packages pkg ON pkg.id = pkgi.package_id
         WHERE pkgi.publication_issue_id = pi.id
           AND pkg.household_id = ?
           AND pkg.status != 'cancelled'
       )
     ORDER BY pi.sort_order ASC
     LIMIT 1`,
    [publicationId, householdId]
  );
  return rows[0] ?? null;
}
```

This query is the database-level implementation of the next-issue resolution algorithm in [../02_Business_Requirements.md](../02_Business_Requirements.md) — note it references that document rather than re-explaining the rule in a comment. Two pieces worth unpacking since they're less common than a plain `JOIN`:

- `NOT EXISTS (SELECT 1 FROM ... WHERE ...)` — a **subquery** (a query nested inside another query) that means "only keep this row if the inner query finds zero matches." Here: "only keep this issue if there's no non-cancelled package already covering it for this household." `SELECT 1` is a convention meaning "I don't care what column comes back, I only care whether any row matched at all."
- `ORDER BY pi.sort_order ASC LIMIT 1` — sort the results by `sort_order` from lowest to highest (`ASC` = ascending), then keep only the first one. This is what picks the *oldest* undelivered issue rather than any arbitrary one.
- `rows[0] ?? null` — plain JavaScript, not SQL: take the first row if there is one, otherwise `null`. `??` is JavaScript's "nullish coalescing" operator — it returns the left side unless that's `null`/`undefined`, in which case it returns the right side.

## Soft Delete vs. Hard Delete

Before writing a `DELETE` statement, check [../03_Database_Design.md](../03_Database_Design.md#soft-delete-strategy):

- Master-data tables (`households`, `publishers`, `publications`, `standing_orders`, `users`): write `deleted_at = NOW()`, never `DELETE FROM`. `NOW()` is a built-in SQL function returning the current date/time.
- Transactional tables (`shipments`, `packages`, `inventory_transactions`, `audit_log`, and their line-item tables): never delete or update rows that represent history — the business rule is always to insert a new, corrective row instead.

## Acceptance Criteria

- Every migration file, once merged, is never edited again.
- Every repository query is parameterized; running `grep -R "query(\`" src/models` and manually inspecting hits should show zero cases of interpolated user input.

## Related

- [../03_Database_Design.md](../03_Database_Design.md) — the authoritative schema.
- [04_Backend_Implementation.md](04_Backend_Implementation.md) — how the repository is called from a service, and what a transaction is.
