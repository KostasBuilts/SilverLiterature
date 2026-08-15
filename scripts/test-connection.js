// Checks that the app can reach the database and that db/schema.sql has been
// applied.    Run with:  npm run test:connection

const db = require('./../src/db');

async function main() {
  const [info] = await db.query('SELECT DB_NAME() AS name, GETUTCDATE() AS now');
  console.log(`Connected to "${info.name}" — server time ${info.now.toISOString()}`);

  const [{ tables }] = await db.query(`
    SELECT COUNT(*) AS tables FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'
  `);

  if (tables === 0) {
    console.log('No tables found. Run db/schema.sql against this database first.');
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
