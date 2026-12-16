// One-time copy of an existing SQL Server database into SQLite.
//
//     node scripts/import-from-sqlserver.js
//
// Run it on the Windows machine that can reach SQL Server. It signs in as your
// Windows account through sqlcmd, so no database password is needed, and takes
// the server and database from DB_SERVER, DB_PORT and DB_NAME in .env.
//
// SQL Server is only read from. It writes to DB_PATH, and refuses to write into
// a database that already has users or households in it.
//
// Sign-ins are not copied, so everyone signs in again. Passwords are unchanged.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('./../src/config'); // also loads .env
const db = require('./../src/db');

// Parents before children, so every reference has something to point at.
const TABLES = [
  'users', 'households', 'publishers', 'publications', 'publication_issues',
  'standing_orders', 'packages', 'package_items', 'activity_log',
];

// SQL Server sends these as '2026-08-15T10:30:00.1234567', meaning UTC.
const DATES = new Set(['at', 'created_at', 'locked_until', 'last_login_at', 'prepared_at', 'closed_at']);

const server = `${process.env.DB_SERVER || 'localhost'},${process.env.DB_PORT || 1433}`;
const database = process.env.DB_NAME || 'SilverLiterature';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-import-'));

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

async function main() {
  const [{ existing }] = await db.query(
    'SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM households) AS existing'
  );
  if (existing > 0) throw new Error(`${config.dbFile} already has data in it. Nothing was changed.`);

  // All or nothing: a half-copied database would be worse than none.
  await db.transaction(async (run) => {
    for (const table of TABLES) {
      const columns = (await run(`SELECT name FROM pragma_table_info('${table}')`)).map((c) => c.name);
      const rows = readTable(table, columns);

      const insert =
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`;
      for (const row of rows) {
        for (const name of DATES) {
          if (row[name]) row[name] = new Date(`${row[name].slice(0, 23)}Z`);
        }
        await run(insert, row);
      }

      console.log(`${table}: ${rows.length}`);
    }
  });

  console.log(`\nCopied into ${config.dbFile}`);
}

main()
  .catch((err) => {
    console.error('\nFailed:', err.stdout?.toString() || err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    // The files hold names and password hashes, so they are not left behind.
    fs.rmSync(scratch, { recursive: true, force: true });
    await db.close();
  });
