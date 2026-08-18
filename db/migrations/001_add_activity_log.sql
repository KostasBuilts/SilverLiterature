/* ============================================================================
   Migration 001 — add the activity log
   ============================================================================
   Adds the table behind the admin-only /activity page. Nothing else changes,
   and no existing table is touched, so your data is safe.

   Run it once against your existing database:

       sqlcmd -S <server> -d <database> -i db/migrations/001_add_activity_log.sql

   or open it in SSMS / Azure Data Studio and press F5.

   Running it twice is harmless — each step checks whether it has already been
   applied.
   ============================================================================ */

IF OBJECT_ID('dbo.activity_log', 'U') IS NULL
BEGIN
    PRINT 'Creating activity_log...';

    CREATE TABLE activity_log (
        id        BIGINT IDENTITY(1,1) PRIMARY KEY,
        at        DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
        user_id   INT           NULL,
        -- The name is copied in rather than looked up through the join, so an
        -- entry still reads correctly years later even if that person has been
        -- renamed or their account switched off.
        user_name NVARCHAR(150) NOT NULL,
        action    NVARCHAR(60)  NOT NULL,      -- 'household.created', 'package.delivered', ...
        summary   NVARCHAR(400) NOT NULL,      -- what changed, in plain words
        CONSTRAINT FK_activity_user FOREIGN KEY (user_id) REFERENCES users(id)
    );
END
ELSE
    PRINT 'activity_log already exists — skipping.';
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_activity_at' AND object_id = OBJECT_ID('dbo.activity_log')
)
BEGIN
    PRINT 'Creating IX_activity_at...';
    -- The log is read newest-first, which is what this index serves.
    CREATE INDEX IX_activity_at ON activity_log (at DESC);
END
ELSE
    PRINT 'IX_activity_at already exists — skipping.';
GO

PRINT 'Migration 001 finished.';
GO
