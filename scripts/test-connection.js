// Checks that the database can be opened and reports what is in it.
// Run with:  npm run test:connection
//
// Opening it creates the file and its tables if they do not exist yet.

const config = require('./../src/config');
const db = require('./../src/db');

async function main() {
  db.open();
  console.log(`Database: ${config.dbFile}`);

  const [{ result }] = await db.query('SELECT integrity_check AS result FROM pragma_integrity_check');
  console.log(`Integrity check: ${result}`);

  const [{ users }] = await db.query('SELECT COUNT(*) AS users FROM users');
  console.log(users === 0 ? 'No users yet — run: npm run create-admin' : `${users} user(s) registered.`);
}

main()
  .catch((err) => {
    console.error('Could not open the database:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
