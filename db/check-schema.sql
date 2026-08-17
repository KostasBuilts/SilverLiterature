/* ============================================================================
   Schema check — reports anything the application needs but cannot find.
   ============================================================================
   Read-only. It changes nothing, so it is safe to run against real data at any
   time.

       sqlcmd -S <server> -d <database> -i db/check-schema.sql

   An empty result means the database matches what the code expects. Anything
   listed needs a migration before that part of the app will work.
   ============================================================================ */

SET NOCOUNT ON;

DECLARE @expected TABLE (table_name SYSNAME, column_name SYSNAME NULL);

-- Only the columns the application actually reads or writes are listed. Extra
-- columns of your own are fine and will not be reported.
INSERT INTO @expected (table_name, column_name) VALUES
    ('users', 'id'), ('users', 'username'), ('users', 'password_hash'),
    ('users', 'full_name'), ('users', 'role'), ('users', 'is_active'),
    ('users', 'failed_login_attempts'), ('users', 'locked_until'), ('users', 'last_login_at'),

    ('sessions', 'session_id'), ('sessions', 'expires'), ('sessions', 'data'), ('sessions', 'user_id'),

    ('households', 'id'), ('households', 'name'), ('households', 'address'),
    ('households', 'phone'), ('households', 'notes'), ('households', 'is_active'),

    ('publishers', 'id'), ('publishers', 'household_id'), ('publishers', 'name'), ('publishers', 'is_active'),

    ('publications', 'id'), ('publications', 'name'), ('publications', 'language'),
    ('publications', 'kind'), ('publications', 'font'),
    ('publications', 'is_periodical'), ('publications', 'is_active'),

    ('publication_issues', 'id'), ('publication_issues', 'publication_id'),
    ('publication_issues', 'label'), ('publication_issues', 'sort_order'),
    ('publication_issues', 'stock'),

    ('standing_orders', 'id'), ('standing_orders', 'household_id'),
    ('standing_orders', 'publication_id'), ('standing_orders', 'quantity'),
    ('standing_orders', 'is_active'),

    ('packages', 'id'), ('packages', 'household_id'), ('packages', 'status'),
    ('packages', 'prepared_by'), ('packages', 'prepared_at'),
    ('packages', 'closed_at'), ('packages', 'failure_reason'),

    ('package_items', 'id'), ('package_items', 'package_id'),
    ('package_items', 'issue_id'), ('package_items', 'quantity'),

    ('activity_log', 'id'), ('activity_log', 'at'), ('activity_log', 'user_id'),
    ('activity_log', 'user_name'), ('activity_log', 'action'), ('activity_log', 'summary');

SELECT
    e.table_name  AS [Table],
    e.column_name AS [Missing column],
    CASE
        WHEN OBJECT_ID('dbo.' + e.table_name, 'U') IS NULL
            THEN 'Whole table is missing'
        ELSE 'Column is missing'
    END AS [Problem]
FROM @expected e
WHERE NOT EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS c
    WHERE c.TABLE_NAME = e.table_name AND c.COLUMN_NAME = e.column_name
)
ORDER BY e.table_name, e.column_name;

-- Tables left over from an earlier design. Harmless, but they hold nothing the
-- application still reads, and they make the database harder to understand.
SELECT TABLE_NAME AS [No longer used — safe to drop once you are sure]
FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_TYPE = 'BASE TABLE'
  AND TABLE_NAME IN (
      'congregations', 'roles', 'languages', 'publication_types',
      'shipments', 'shipment_items', 'inventory_transactions',
      'stock_adjustments', 'audit_log', 'application_settings', 'schema_migrations'
  )
ORDER BY TABLE_NAME;
