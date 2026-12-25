-- Lets a past issue be taken off the stock page while the packages it went out
-- in still show it.
ALTER TABLE publication_issues ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
