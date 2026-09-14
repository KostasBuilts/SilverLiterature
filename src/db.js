// Talking to MySQL.
//
// Two functions cover everything: `query` for a single statement, and
// `transaction` for several that must succeed or fail together.

const mysql = require('mysql2/promise');
const config = require('./config');

let pool = null;

function connect() {
  if (!pool) {
    // One pool of reusable connections, shared by the whole app. Opening a
    // fresh connection per request would be far slower.
    pool = mysql.createPool({
      ...config.db,
      waitForConnections: true,
      connectionLimit: 10,

      // Write queries as `WHERE id = :id` and pass { id } — far easier to read
      // than counting question marks, and impossible to get out of order.
      namedPlaceholders: true,

      // Everything is stored as UTC. Without this, the driver would convert
      // JavaScript dates using whatever time zone the machine happens to be in,
      // so a lockout saved on the server and read back in a container would
      // disagree by hours.
      timezone: 'Z',

      charset: 'utf8mb4',
    });
  }
  return pool;
}

/**
 * Runs one statement.
 *
 * For a SELECT this gives back the rows:
 *
 *   const rows = await query('SELECT * FROM households WHERE id = :id', { id: 4 });
 *
 * For anything that changes data it gives back a summary instead, with
 * `insertId` (the id MySQL assigned to a new row) and `affectedRows` (how many
 * rows actually changed — worth checking when the WHERE clause is what decides
 * whether the change was allowed at all):
 *
 *   const result = await query('INSERT INTO households (name) VALUES (:name)', { name });
 *   result.insertId;
 *
 * Values always travel separately from the SQL text and are escaped by the
 * driver. Pasting them into the string instead would let anything typed into a
 * form change what the query does — which is how SQL injection works.
 */
async function query(text, params = {}) {
  const [result] = await connect().query(text, clean(params));
  return result;
}

/**
 * Runs several statements as one all-or-nothing unit.
 *
 * If anything inside throws, every change made so far is undone. Making up a
 * package writes a package row and its items and takes stock off the shelf;
 * without this, a failure halfway would leave literature missing with nothing
 * to show for it.
 *
 *   await transaction(async (run) => {
 *     const pkg = await run('INSERT INTO packages ...', { ... });
 *     await run('INSERT INTO package_items ...', { packageId: pkg.insertId });
 *   });
 *
 * `run` behaves exactly like `query` above, but on the transaction's own
 * connection. Using `query` inside a transaction would borrow a different
 * connection and quietly sit outside it.
 */
async function transaction(work) {
  const conn = await connect().getConnection();
  await conn.beginTransaction();

  const run = async (text, params = {}) => {
    const [result] = await conn.query(text, clean(params));
    return result;
  };

  try {
    const value = await work(run);
    await conn.commit();
    return value;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    // Always hand the connection back, or the pool runs dry after ten failures.
    conn.release();
  }
}

// The driver rejects `undefined`, which is easy to produce by accident from a
// missing object property. SQL has no such concept anyway — the intent is NULL.
function clean(params) {
  const out = {};
  for (const [key, value] of Object.entries(params)) {
    out[key] = value === undefined ? null : value;
  }
  return out;
}

/**
 * Was this error MySQL refusing a duplicate?
 *
 * Raised when a unique index is violated — a username already taken, a
 * publication already on a household's list. Worth catching so the user gets a
 * plain sentence instead of an error page. 1062 is MySQL's ER_DUP_ENTRY.
 */
function isDuplicate(err) {
  return err?.errno === 1062 || err?.code === 'ER_DUP_ENTRY';
}

async function close() {
  if (!pool) return;
  await pool.end();
  pool = null;
}

module.exports = { query, transaction, isDuplicate, close };
