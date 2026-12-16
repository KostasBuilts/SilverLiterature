# Migrations

`db/schema.sql` builds an empty database. Once a database holds real data it
must never be rebuilt, so every change after that goes here instead, as a
numbered file, starting at 002 (the schema itself counts as 001):

```
002_add_something.sql
003_widen_a_column.sql
```

The application applies any it has not had yet when it next starts. All of them
run in one transaction: if one fails, the database is left as it was and the app
does not start.

Rules that keep this trustworthy:

- **One change per file.** Easier to read, and easier to undo by hand if it goes
  wrong.
- **Never edit a file once it has been run.** Anyone who already applied it
  would not pick up the edit, and the two databases would quietly differ. Write
  a new file that corrects it.
- **Do not write `BEGIN` or `COMMIT`.** The application supplies the transaction.
- **Update `db/schema.sql` in the same commit**, so a database built from
  scratch matches one that got there by migration.

Back up the database before starting a version that brings a new migration (see
`README-DOCKER.md`).
