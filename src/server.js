// Starts the web server, over https when a certificate is configured.

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');

const app = require('./app');
const config = require('./config');
const db = require('./db');

// Open the database now, so a problem with it stops the app at startup rather
// than showing up on the first request.
db.open();

const server = config.useHttps
  ? https.createServer(
      { key: fs.readFileSync(config.ssl.keyFile), cert: fs.readFileSync(config.ssl.certFile) },
      app
    )
  : http.createServer(app);

// Listening on every interface, not just localhost, so the site is reachable
// from outside the machine it runs on — a virtual machine's host, for instance.
server.listen(config.port, '0.0.0.0', () => {
  const scheme = config.useHttps ? 'https' : 'http';
  console.log(`SilverLiterature running at ${scheme}://localhost:${config.port}`);
  if (!config.useHttps) {
    console.log('Running without a certificate. See README-SSL.md to turn on https.');
  }
});

// On shutdown, stop taking new requests, let the ones in progress finish, then
// close the database. Cutting off mid-request could leave a half-made package.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nShutting down...');
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  });
}
