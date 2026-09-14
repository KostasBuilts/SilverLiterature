// Checks that the app can reach the database and that db/schema.sql has been
// applied.    Run with:  npm run test:connection

const db = require('./../src/db');

async function main() {
  const [info] = await db.query('SELECT DATABASE() AS name, UTC_TIMESTAMP() AS now, VERSION() AS version');
  console.log(`Connected to "${info.name}" on MySQL ${info.version}`);
  console.log(`Server time (UTC): ${info.now.toISOString()}`);

  // Scoped to this database — without the filter it would count every table on
  // the whole server.
  const [{ tables }] = await db.query(
    `SELECT COUNT(*) AS tables FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`
  );

  if (tables === 0) {
    console.log('No tables found. Load db/schema.sql into this database first.');
    return;
  }

  console.log(`${tables} tables found.`);

  const [{ users }] = await db.query('SELECT COUNT(*) AS users FROM users');
  console.log(users === 0 ? 'No users yet — run: npm run create-admin' : `${users} user(s) registered.`);
}

main()
  .catch((err) => {
    console.error('Could not connect:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
