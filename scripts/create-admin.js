// Creates the first administrator account.
//
// Interactive on purpose: the password is typed at a prompt rather than passed
// as an argument, so it never lands in your shell history or in the process
// list where other users on the machine could read it.
//
// Run with:  npm run create-admin

const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const { stdin, stdout } = require('node:process');

const db = require('./../src/db/pool');
const authService = require('./../src/services/auth.service');
const userRepository = require('./../src/models/user.repository');

const MIN_PASSWORD_LENGTH = 12;

// Output stream that can be silenced on demand. One readline interface is used
// for the whole script; while a password is being typed we stop passing its
// echo through to the terminal, so nothing appears on screen.
let muted = false;
const maybeEcho = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) stdout.write(chunk, encoding);
    callback();
  },
});

const rl = readline.createInterface({ input: stdin, output: maybeEcho, terminal: true });

async function ask(prompt) {
  return (await rl.question(prompt)).trim();
}

async function askHidden(prompt) {
  stdout.write(prompt);
  muted = true;
  try {
    return await rl.question('');
  } finally {
    muted = false;
    stdout.write('\n'); // the newline the user's Enter would have produced
  }
}

async function main() {
  const [congregation] = await db.query('SELECT TOP 1 id, name FROM congregations ORDER BY id;');
  if (!congregation) {
    throw new Error('No congregation found. Run db/schema.sql first — it seeds one.');
  }

  const [role] = await db.query(`SELECT id FROM roles WHERE name = 'admin';`);
  if (!role) {
    throw new Error("No 'admin' role found. Run db/schema.sql first — it seeds the roles.");
  }

  console.log(`Creating an administrator for: ${congregation.name}\n`);

  const username = await ask('Username: ');
  if (!username) throw new Error('Username is required.');

  const existing = await userRepository.findByUsername(username);
  if (existing) throw new Error(`A user named "${username}" already exists.`);

  const fullName = await ask('Full name: ');
  if (!fullName) throw new Error('Full name is required.');

  const email = await ask('Email (optional): ');

  const password = await askHidden('Password: ');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const confirmation = await askHidden('Confirm password: ');
  if (password !== confirmation) throw new Error('Passwords do not match.');

  const passwordHash = await authService.hashPassword(password);

  const id = await userRepository.insert({
    congregationId: congregation.id,
    roleId: role.id,
    username,
    email: email || null,
    passwordHash,
    fullName,
  });

  console.log(`\nCreated administrator "${username}" (id ${id}). You can now sign in.`);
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
