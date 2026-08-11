// Process entry point: verify the database, start listening, shut down cleanly.

const app = require('./app');
const config = require('./config/env');
const db = require('./db/pool');
const logger = require('./logger');
const SqlServerSessionStore = require('./db/sessionStore');

let server;
let pruneTimer;

async function start() {
  // Connect before accepting traffic. Failing here is far clearer than serving
  // a page that errors on its first query.
  await db.getPool();

  // Expired sessions are ignored on read, but would otherwise pile up forever.
  pruneTimer = setInterval(() => SqlServerSessionStore.pruneExpired(), 60 * 60 * 1000);
  pruneTimer.unref(); // don't let this timer alone keep the process alive

  server = app.listen(config.port, () => {
    logger.info(`SilverLiterature listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });
}

/**
 * Stops accepting new connections, lets in-flight requests finish, then closes
 * the database pool.
 *
 * Without this, a restart could cut off a request midway — and a half-finished
 * package preparation is exactly the kind of thing this system exists to
 * prevent.
 */
async function shutdown(signal) {
  logger.info(`${signal} received — shutting down`);
  clearInterval(pruneTimer);

  const forceExit = setTimeout(() => {
    logger.error('Shutdown timed out after 10s — exiting immediately');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await db.close();
    logger.info('Shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error('Error during shutdown', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// A crash mid-request can leave state inconsistent, so log loudly and let the
// process manager restart us rather than continuing in an unknown state.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', reason instanceof Error ? reason : new Error(String(reason)));
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception — exiting', err);
  process.exit(1);
});

start().catch((err) => {
  logger.error('Failed to start', err);
  process.exit(1);
});
