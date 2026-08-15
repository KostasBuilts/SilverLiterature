// Talking to SQL Server.
//
// Two functions cover everything: `query` for a single statement, and
// `transaction` for several that must succeed or fail together.

const sql = require('mssql');
const config = require('./config');

let poolPromise = null;

function connect() {
  if (!poolPromise) {
    // One pool of reusable connections, shared by the whole app. Opening a
    // fresh connection per request would be far slower.
    poolPromise = new sql.ConnectionPool({ ...config.db, pool: { max: 10, min: 0 } })
      .connect()
      .catch((err) => {
        poolPromise = null; // let the next call try again
        throw err;
      });
  }
  return poolPromise;
}

// Values always travel separately from the SQL text. Pasting them into the
// string instead would let anything typed into a form change what the query
// does — which is how SQL injection works.
function bind(request, params) {
  for (const [name, value] of Object.entries(params)) {
    request.input(name, value === undefined ? null : value);
  }
  return request;
}

/**
 * Runs one statement and returns its rows.
 *
 *   const rows = await query('SELECT * FROM households WHERE id = @id', { id: 4 });
 */
async function query(text, params = {}) {
  const pool = await connect();
  const result = await bind(pool.request(), params).query(text);
  return result.recordset ?? [];
}

/**
 * Runs several statements as one all-or-nothing unit.
 *
 * If anything inside throws, every change made so far is undone. Preparing a
 * package writes a package row and its items; without this, a failure halfway
 * would leave a package with some of its literature missing.
 *
 *   await transaction(async (run) => {
 *     const [pkg] = await run('INSERT ... OUTPUT inserted.id VALUES ...', { ... });
 *     await run('INSERT INTO package_items ...', { packageId: pkg.id });
 *   });
 */
async function transaction(work) {
  const pool = await connect();
  const tx = new sql.Transaction(pool);
  await tx.begin();

  const run = async (text, params = {}) => {
    const result = await bind(new sql.Request(tx), params).query(text);
    return result.recordset ?? [];
  };

  try {
    const value = await work(run);
    await tx.commit();
    return value;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

async function close() {
  if (!poolPromise) return;
  const pool = await poolPromise;
  await pool.close();
  poolPromise = null;
}

module.exports = { query, transaction, close };
