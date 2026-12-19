// Copies the data out of a SQL Server database into a backup file that the
// application can load.
//
//     npm run export:sqlserver
//     npm run export:sqlserver -- --out data/backups/old-server.json
//
// Options (each can also be set in .env, as DB_SERVER, DB_PORT and DB_NAME):
//
//     --server    host,port       default localhost,1433
//     --database  name            default SilverLiterature
//     --out       file            default data/backups/sqlserver-<date>.json
//
// Run it on the Windows machine that can reach SQL Server. It signs in as your
// Windows account through sqlcmd, so no database password is needed, and it only
// reads: SQL Server is not changed.
//
// Then sign in to the application as an administrator, open Backup, and load the
// file there.
//
// Like every backup, the file holds no user accounts and no passwords. Usernames
// are read only to record who prepared each package, and the people who need to
// sign in are added on the new server with "Add user". The file does hold names,
// addresses and phone numbers, so keep it private. The default folder is
// ignored by git.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('dotenv').config();
const { FORMAT, VERSION, TABLES, USER_LINKS } = require('./../src/backupFormat');

// What to read from each table. Spelled out rather than "SELECT *", so a column
// the application does not know about can never end up in the file.
const COLUMNS = {
  households: ['id', 'name', 'address', 'phone', 'notes', 'is_active', 'created_at'],
  publishers: ['id', 'household_id', 'name', 'is_active'],
  publications: ['id', 'name', 'language', 'kind', 'font', 'is_periodical', 'is_active', 'created_at'],
  publication_issues: ['id', 'publication_id', 'label', 'sort_order', 'stock', 'created_at'],
  standing_orders: ['id', 'household_id', 'publication_id', 'quantity', 'is_active'],
  packages: ['id', 'household_id', 'status', 'prepared_by', 'prepared_at', 'closed_at', 'failure_reason'],
  package_items: ['id', 'package_id', 'issue_id', 'quantity'],
  activity_log: ['id', 'at', 'user_id', 'user_name', 'action', 'summary'],
};

// SQL Server sends these as '2026-08-15T10:30:00.1234567', meaning UTC.
const DATES = new Set(['at', 'created_at', 'prepared_at', 'closed_at']);

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  if (at !== -1) {
    const value = process.argv[at + 1];
    if (!value || value.startsWith('--')) throw new Error(`--${name} needs a value.`);
    return value;
  }
  return fallback;
}

const server = option('server', `${process.env.DB_SERVER || 'localhost'},${process.env.DB_PORT || 1433}`);
const database = option('database', process.env.DB_NAME || 'SilverLiterature');
const target = path.resolve(
  option('out', path.join('data', 'backups', `sqlserver-${new Date().toISOString().slice(0, 10)}.json`))
);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-export-'));

/** Reads one table as a list of objects, by asking SQL Server for JSON. */
function readTable(table, columns) {
  const out = path.join(scratch, `${table}.json`);
  const list = columns.map((c) => `[${c}]`).join(', ');
  execFileSync('sqlcmd', [
    '-S', server, '-d', database,
    '-E', // Windows sign-in
    '-C', // accept a self-signed certificate
    '-b', // fail loudly
    '-y', '0', // do not cut long values short
    '-u', '-o', out, // Unicode output, so Greek and other scripts survive
    '-Q', `SET NOCOUNT ON; SELECT (SELECT ${list} FROM ${table} ORDER BY id FOR JSON PATH, INCLUDE_NULL_VALUES)`,
  ]);
  const text = fs.readFileSync(out, 'utf16le').replace(/^\uFEFF/, '').trim();
  return text === 'NULL' || text === '' ? [] : JSON.parse(text); // NULL: empty table
}

/** Makes a row match what the application stores: 0 or 1 for yes/no, UTC text for dates. */
function tidy(row) {
  for (const [name, value] of Object.entries(row)) {
    if (typeof value === 'boolean') row[name] = Number(value);
    else if (DATES.has(name) && value) row[name] = new Date(`${value.slice(0, 23)}Z`).toISOString();
  }
  return row;
}

function main() {
  // Usernames only, to turn user ids into names. Nothing else is read from here.
  const users = new Map(readTable('users', ['id', 'username']).map((u) => [u.id, u.username]));

  const tables = {};
  for (const table of TABLES) {
    const link = USER_LINKS[table];
    tables[table] = readTable(table, COLUMNS[table]).map((row) => {
      tidy(row);
      if (link) {
        row[link.name] = users.get(row[link.column]) ?? null;
        delete row[link.column];
      }
      return row;
    });
    console.log(`${table}: ${tables[table].length}`);
  }

  const file = { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), tables };

  fs.mkdirSync(path.dirname(target), { recursive: true });
  // "wx" refuses to overwrite, so an earlier export is never lost by accident.
  fs.writeFileSync(target, `${JSON.stringify(file, null, 1)}\n`, { flag: 'wx' });

  console.log(`\nWritten to ${target}`);
  console.log('Next: sign in as an administrator, open Backup, and load this file.');
}

try {
  main();
} catch (err) {
  console.error('\nFailed:', err.code === 'EEXIST' ? `${target} already exists. Pick another name with --out.` : err.stdout?.toString() || err.message);
  process.exitCode = 1;
} finally {
  // The scratch files hold names and addresses, so they are not left behind.
  fs.rmSync(scratch, { recursive: true, force: true });
}
