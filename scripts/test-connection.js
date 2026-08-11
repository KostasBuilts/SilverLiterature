// Checks that Node can reach SQL Server and that db/schema.sql has been applied.
// Run with:  npm run test:connection

const db = require('./../src/db/pool');
const config = require('./../src/config/env');

const EXPECTED_TABLES = [
  'congregations',
  'roles',
  'users',
  'sessions',
  'households',
  'publishers',
  'languages',
  'publication_types',
  'publications',
  'publication_issues',
  'standing_orders',
  'shipments',
  'shipment_items',
  'packages',
  'package_items',
  'inventory_transactions',
  'audit_log',
  'application_settings',
];

async function main() {
  console.log(`Connecting to ${config.db.server}:${config.db.port}/${config.db.database} as ${config.db.user}...`);

  const [info] = await db.query('SELECT GETUTCDATE() AS serverTimeUtc, @@VERSION AS version;');
  console.log('Connected.');
  console.log('  Server time (UTC):', info.serverTimeUtc);
  console.log('  Version:', String(info.version).split('\n')[0].trim());

  const rows = await db.query(`SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE';`);
  const found = new Set(rows.map((r) => r.name));
  const missing = EXPECTED_TABLES.filter((t) => !found.has(t));

  console.log(`\nTables: ${found.size} found, ${EXPECTED_TABLES.length} expected.`);

  if (missing.length > 0) {
    console.log('  Missing:', missing.join(', '));
    console.log('\nRun db/schema.sql against this database to create them.');
  } else {
    console.log('  All expected tables present.');

    const [{ count: roleCount }] = await db.query('SELECT COUNT(*) AS count FROM roles;');
    const [{ count: userCount }] = await db.query('SELECT COUNT(*) AS count FROM users;');
    console.log(`  Roles seeded: ${roleCount}`);
    console.log(`  Users: ${userCount}${userCount === 0 ? '  (run `npm run create-admin` to add the first one)' : ''}`);
  }
}

main()
  .catch((err) => {
    console.error('\nFailed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
