# Migrations

`db/schema.sql` builds an empty database. Once a database holds real data it
must never be rebuilt, so every change after that goes here instead, as a
numbered file:

```
001_add_something.sql
002_widen_a_column.sql
```

Rules that keep this trustworthy:

- **One change per file.** Easier to read, easier to undo by hand if it goes
  wrong.
- **Never edit a file once it has been run.** Anyone who already applied it
  would not pick up the edit, and the two databases would quietly differ. Write
  a new file that corrects it.
- **Make it safe to run twice.** Guard each step, so a half-finished run can be
  repeated without failing:

  ```sql
  -- add a column only if it is not already there
  SET @sql = (
    SELECT IF(COUNT(*) = 0,
      'ALTER TABLE households ADD COLUMN email VARCHAR(255) NULL',
      'SELECT ''already applied''')
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'households' AND column_name = 'email'
  );
  PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  ```

  MySQL has no `ADD COLUMN IF NOT EXISTS`, which is why that is more ceremony
  than it looks like it should be.
- **Update `db/schema.sql` in the same commit**, so a database built from
  scratch matches one that got there by migration.

Run one with:

```bash
mysql -u <user> -p <database> < db/migrations/001_add_something.sql
```

`db/check-schema.sql` reports anything the code expects but cannot find — worth
running after any migration.

*(This folder is empty because the MySQL schema was created complete. The
earlier SQL Server migration was removed with the rest of the SQL Server
support.)*
