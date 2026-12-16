// Talking to SQLite.
//
// Two functions cover everything: `query` for a single statement, and
// `transaction` for several that must succeed or fail together.
//
// The whole database is one file, given by DB_PATH. SQLite is built into Node,
// so there is no database server to run.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const SQL_DIR = path.join(__dirname, '..', 'db');

// SQLite has no date type, so dates are stored as UTC text such as
// '2026-08-15T10:30:00.000Z', which sorts and compares correctly. These columns
// are turned back into Date objects on the way out.
const DATE_COLUMNS = new Set([
  'at', 'expires', 'created_at', 'locked_until', 'last_login_at', 'prepared_at', 'closed_at',
]);

let connection = null;

/** Opens the database, creating and upgrading it as needed. */
function open() {
  if (connection) return connection;

  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
  const db = new DatabaseSync(config.dbFile, { timeout: 5000 });
  try {
    // WAL lets reads carry on during a write. FULL makes sure a saved change is
    // on disk before we report it saved, even if the machine stops right after.
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }
  connection = db;
  return connection;
}

// A new database gets db/schema.sql. An existing one gets any numbered script in
// db/migrations/ that it has not had yet. PRAGMA user_version records how far it
// has got. Version 1 is the first schema, so migrations are numbered from 002.
function migrate(db) {
  const dir = path.join(SQL_DIR, 'migrations');
  const migrations = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter((file) => /^\d+_.*\.sql$/.test(file))
    .map((file) => ({ number: parseInt(file, 10), file: path.join(dir, file) }))
    .sort((a, b) => a.number - b.number);
  const latest = Math.max(1, ...migrations.map((m) => m.number));

  // IMMEDIATE takes the write lock before looking, so two processes starting at
  // once cannot both decide the database is empty.
  db.exec('BEGIN IMMEDIATE');
  try {
    const { user_version: version } = db.prepare('PRAGMA user_version').get();

    if (version === 0) {
      db.exec(fs.readFileSync(path.join(SQL_DIR, 'schema.sql'), 'utf8'));
    } else {
      for (const m of migrations) {
        if (m.number > version) db.exec(fs.readFileSync(m.file, 'utf8'));
      }
    }

    if (version < latest) db.exec(`PRAGMA user_version = ${latest}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Values always travel separately from the SQL text. Pasting them into the
// string instead would let anything typed into a form change what the query
// does — which is how SQL injection works.
function bindable(value) {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return Number(value);
  return value;
}

function execute(text, params) {
  const statement = open().prepare(text);
  statement.setAllowUnknownNamedParameters(true);

  const values = {};
  for (const [name, value] of Object.entries(params)) values[name] = bindable(value);

  const dates = statement.columns().filter((c) => DATE_COLUMNS.has(c.column)).map((c) => c.name);

  return statement.all(values).map((row) => {
    const plain = { ...row };
    for (const name of dates) {
      if (plain[name] !== null) plain[name] = new Date(plain[name]);
    }
    return plain;
  });
}

// There is one connection, so work is queued. Without this, a request arriving
// while a transaction is waiting on something would run inside that transaction,
// and be undone along with it if it failed.
let queue = Promise.resolve();

function inTurn(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

/**
 * Runs one statement and returns its rows.
 *
 *   const rows = await query('SELECT * FROM households WHERE id = @id', { id: 4 });
 */
function query(text, params = {}) {
  return inTurn(() => execute(text, params));
}

/**
 * Runs several statements as one all-or-nothing unit.
 *
 * If anything inside throws, every change made so far is undone. Preparing a
 * package writes a package row and its items; without this, a failure halfway
 * would leave a package with some of its literature missing.
 *
 * Inside, use `run` and never `query`: `query` waits for the transaction to
 * finish, so calling it from within would wait forever.
 *
 *   await transaction(async (run) => {
 *     const [pkg] = await run('INSERT ... RETURNING id', { ... });
 *     await run('INSERT INTO package_items ...', { packageId: pkg.id });
 *   });
 */
function transaction(work) {
  return inTurn(async () => {
    const db = open();
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = await work(async (text, params = {}) => execute(text, params));
      db.exec('COMMIT');
      return value;
    } catch (err) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw err;
    }
  });
}

/** Was this error a "that value is already taken" refusal? */
function isDuplicate(err) {
  // SQLite's codes for a broken UNIQUE and PRIMARY KEY constraint.
  return err.errcode === 2067 || err.errcode === 1555;
}

function close() {
  return inTurn(() => {
    connection?.close();
    connection = null;
  });
}

module.exports = { open, query, transaction, isDuplicate, close };
