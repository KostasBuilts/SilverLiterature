// Starts the web server.

const app = require('./app');
const config = require('./config');
const db = require('./db');

const server = app.listen(config.port, () => {
  console.log(`SilverLiterature running at http://localhost:${config.port}`);
});

// On shutdown, stop taking new requests, let the ones in progress finish, then
// close the database. Cutting off mid-request could leave a half-prepared
// package behind.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nShutting down...');
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  });
}
