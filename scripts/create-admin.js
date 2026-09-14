// Creates the first administrator account.    Run with:  npm run create-admin
//
// The password is typed at a prompt rather than passed on the command line, so
// it does not end up in your shell history.

const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const db = require('./../src/db');
const auth = require('./../src/auth');

// An output stream that can be silenced. While a password is being typed we
// stop passing the echo through, so nothing shows on screen.
let hide = false;
const output = new Writable({
  write(chunk, encoding, callback) {
    if (!hide) process.stdout.write(chunk, encoding);
    callback();
  },
});

const rl = readline.createInterface({ input: process.stdin, output, terminal: true });

const ask = async (question) => (await rl.question(question)).trim();

async function askPassword(question) {
  process.stdout.write(question);
  hide = true;
  try {
    return await rl.question('');
  } finally {
    hide = false;
    process.stdout.write('\n'); // the newline their Enter would have shown
  }
}

async function main() {
  const username = await ask('Username: ');
  if (!username) throw new Error('Username is required.');

  const [existing] = await db.query('SELECT id FROM users WHERE username = :username', { username });
  if (existing) throw new Error(`"${username}" already exists.`);

  const fullName = await ask('Full name: ');
  if (!fullName) throw new Error('Full name is required.');

  const password = await askPassword('Password: ');
  if (password.length < 12) throw new Error('Password must be at least 12 characters.');

  if ((await askPassword('Confirm password: ')) !== password) {
    throw new Error('Passwords do not match.');
  }

  await db.query(
    `INSERT INTO users (username, password_hash, full_name, role)
     VALUES (:username, :hash, :fullName, 'admin')`,
    { username, hash: await auth.hashPassword(password), fullName }
  );

  console.log(`\nCreated administrator "${username}". You can sign in now.`);
}

main()
  .catch((err) => {
    console.error('\nFailed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await db.close();
  });
