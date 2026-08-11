// SQL Server connection pool, plus the two helpers every repository uses.
//
// Opening a fresh connection per request would be slow, so the driver keeps a
// small set of connections open and hands them out as needed. Everything in
// models/ goes through `query()` or through a transaction created by
// `withTransaction()` — nothing talks to the `mssql` package directly.

const sql = require('mssql');
const config = require('./../config/env');
const logger = require('./../logger');

let poolPromise = null;

/** Returns the shared pool, connecting on first use. */
function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool({
      server: config.db.server,
      port: config.db.port,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      options: config.db.options,
      pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    })
      .connect()
      .then((pool) => {
        logger.info(`Connected to SQL Server at ${config.db.server}:${config.db.port}/${config.db.database}`);
        pool.on('error', (err) => logger.error('SQL Server pool error', err));
        return pool;
      })
      .catch((err) => {
        // Reset so a later attempt can retry rather than reusing a rejected promise.
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

/**
 * Binds named parameters onto an mssql Request.
 *
 * Parameters are always passed separately from the SQL text — this is what
 * makes SQL injection impossible. Never build a query by concatenating values
 * into the string. See docs/06_Security.md.
 *
 * `params` is a plain object: { householdId: 42, name: 'Smith' }
 * referenced in SQL as @householdId, @name.
 */
function applyParams(request, params = {}) {
  for (const [key, value] of Object.entries(params)) {
    // The driver rejects `undefined`, which is easy to produce by accident from
    // a missing object property. SQL has no such concept anyway — the intent is
    // always NULL.
    request.input(key, value === undefined ? null : value);
  }
  return request;
}

/**
 * Runs a query outside any transaction.
 *
 * @param {string} text  SQL with @named placeholders
 * @param {object} params  values for those placeholders
 * @returns {Promise<Array>} the result rows
 */
async function query(text, params = {}) {
  const pool = await getPool();
  const result = await applyParams(pool.request(), params).query(text);
  return result.recordset ?? [];
}

/**
 * Runs `work` inside a database transaction, committing if it returns and
 * rolling back if it throws.
 *
 * A transaction groups several statements so they either all take effect or
 * none do. Every multi-step write in this system uses one — for example,
 * creating a package writes the package, its items, and its inventory
 * transactions together; a partial write there would corrupt the ledger.
 *
 * `work` receives a `tx` object with the same `query()` shape as above:
 *
 *   await withTransaction(async (tx) => {
 *     await tx.query('INSERT INTO ...', { ... });
 *     await tx.query('INSERT INTO ...', { ... });
 *   });
 */
async function withTransaction(work) {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  const tx = {
    async query(text, params = {}) {
      const result = await applyParams(new sql.Request(transaction), params).query(text);
      return result.recordset ?? [];
    },
  };

  try {
    const outcome = await work(tx);
    await transaction.commit();
    return outcome;
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (rollbackErr) {
      // Report the rollback failure but let the original error propagate —
      // it is the one that explains what actually went wrong.
      logger.error('Transaction rollback failed', rollbackErr);
    }
    throw err;
  }
}

/** Closes the pool. Called during graceful shutdown. */
async function close() {
  if (!poolPromise) return;
  const pool = await poolPromise;
  await pool.close();
  poolPromise = null;
  logger.info('SQL Server pool closed');
}

module.exports = { getPool, query, withTransaction, close, sql };
