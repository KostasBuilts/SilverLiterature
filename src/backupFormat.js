// What a backup file looks like.
//
// Shared by the application (src/backup.js) and by the SQL Server export tool
// (scripts/export-from-sqlserver.js), so the two always write and read the same
// thing. It needs nothing else, which lets the tool use it without a database
// or a .env file.
//
// A backup is one JSON file:
//
//     { "format": "silverliterature-backup", "version": 1, "createdAt": "...",
//       "tables": { "households": [ { "id": 1, "name": "...", ... } ], ... } }
//
// It holds everything except user accounts and passwords.

const FORMAT = 'silverliterature-backup';
const VERSION = 1;

// Parents before children, so every row has something to point at when it is
// loaded. Deleting goes the other way round. `users` and `sessions` are left
// out on purpose: a backup never changes who can sign in.
const TABLES = [
  'households',
  'publishers',
  'publications',
  'publication_issues',
  'standing_orders',
  'packages',
  'package_items',
  'activity_log',
];

// Two columns point at a user. User ids mean nothing on another server, so the
// file holds the username instead, under `name`, and it is turned back into an
// id for whoever has that username when the backup is loaded.
const USER_LINKS = {
  packages: { column: 'prepared_by', name: 'prepared_by_username' },
  activity_log: { column: 'user_id', name: 'username' },
};

module.exports = { FORMAT, VERSION, TABLES, USER_LINKS };
