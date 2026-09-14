-- ============================================================================
-- Schema check — reports anything the application needs but cannot find.
-- ============================================================================
-- Read-only. It changes nothing, so it is safe to run against real data.
--
--     mysql -u <user> -p <database> < db/check-schema.sql
--
-- "Everything the application needs is present" means you are good. Anything
-- else listed needs a migration before that part of the app will work.
-- ============================================================================

CREATE TEMPORARY TABLE IF NOT EXISTS expected (
    table_name  VARCHAR(64) NOT NULL,
    column_name VARCHAR(64) NOT NULL
);
TRUNCATE expected;

-- Only the columns the application actually reads or writes are listed. Extra
-- columns of your own are fine and will not be reported.
INSERT INTO expected (table_name, column_name) VALUES
    ('users','id'),('users','username'),('users','password_hash'),
    ('users','full_name'),('users','role'),('users','is_active'),
    ('users','failed_login_attempts'),('users','locked_until'),('users','last_login_at'),

    ('sessions','session_id'),('sessions','expires'),('sessions','data'),('sessions','user_id'),

    ('households','id'),('households','name'),('households','address'),
    ('households','phone'),('households','notes'),('households','is_active'),

    ('publishers','id'),('publishers','household_id'),('publishers','name'),('publishers','is_active'),

    ('publications','id'),('publications','name'),('publications','language'),
    ('publications','kind'),('publications','font'),
    ('publications','is_periodical'),('publications','is_active'),

    ('publication_issues','id'),('publication_issues','publication_id'),
    ('publication_issues','label'),('publication_issues','sort_order'),('publication_issues','stock'),

    ('standing_orders','id'),('standing_orders','household_id'),
    ('standing_orders','publication_id'),('standing_orders','quantity'),('standing_orders','is_active'),

    ('packages','id'),('packages','household_id'),('packages','status'),
    ('packages','prepared_by'),('packages','prepared_at'),
    ('packages','closed_at'),('packages','failure_reason'),

    ('package_items','id'),('package_items','package_id'),
    ('package_items','issue_id'),('package_items','quantity'),

    ('activity_log','id'),('activity_log','at'),('activity_log','user_id'),
    ('activity_log','user_name'),('activity_log','action'),('activity_log','summary');

SELECT
    e.table_name  AS `Table`,
    e.column_name AS `Missing`,
    IF((SELECT COUNT(*) FROM information_schema.tables t
        WHERE t.table_schema = DATABASE() AND t.table_name = e.table_name) = 0,
       'Whole table is missing', 'Column is missing') AS `Problem`
FROM expected e
WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = DATABASE()
      AND c.table_name = e.table_name
      AND c.column_name = e.column_name
)
ORDER BY e.table_name, e.column_name;

-- CHECK constraints are only enforced from MySQL 8.0.16. On anything older the
-- rules in schema.sql are accepted and then quietly ignored, so bad data can
-- get in without complaint.
SELECT CONCAT('MySQL ', VERSION(),
              ' — CHECK constraints are NOT enforced below 8.0.16') AS `Warning`
WHERE SUBSTRING_INDEX(VERSION(), '-', 1) < '8.0.16';

DROP TEMPORARY TABLE expected;
