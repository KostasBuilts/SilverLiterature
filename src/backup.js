// Taking a backup of the data, and loading one back.
//
// A backup holds everything except user accounts and passwords (see
// backupFormat.js), so loading one never changes who can sign in, and a backup
// file never carries anything that could be used to sign in.

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const db = require('./db');
const activity = require('./activity');
const { badRequest } = require('./errors');
const { FORMAT, VERSION, TABLES, USER_LINKS } = require('./backupFormat');

// How many pre-restore copies of the whole database to keep.
const KEEP_COPIES = 5;

/** Reads every table at one moment and returns the backup as an object. */
function create() {
  // A transaction, so the tables all come from the same instant even if
  // someone is saving something while the backup is made.
  return db.transaction(async (run) => {
    const users = new Map((await run('SELECT id, username FROM users')).map((u) => [u.id, u.username]));

    const tables = {};
    for (const table of TABLES) {
      const link = USER_LINKS[table];
      tables[table] = (await run(`SELECT * FROM ${table} ORDER BY id`)).map((row) => {
        if (link) {
          // The username goes in the file, not the id: ids differ between servers.
          row[link.name] = users.get(row[link.column]) ?? null;
          delete row[link.column];
        }
        return row;
      });
    }

    return { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), tables };
  });
}

/** Checks the shape of an uploaded file, before anything is touched. */
function check(file) {
  if (!file || typeof file !== 'object' || file.format !== FORMAT) {
    throw badRequest('That is not a SilverLiterature backup file.');
  }
  if (file.version !== VERSION) {
    throw badRequest(
      file.version > VERSION
        ? 'This backup was made by a newer version of SilverLiterature. Update this server first.'
        : 'This backup is in an older format that cannot be loaded.'
    );
  }

  const tables = file.tables;
  if (!tables || typeof tables !== 'object' || Array.isArray(tables)) {
    throw badRequest('The backup has no data in it.');
  }
  for (const name of Object.keys(tables)) {
    if (!TABLES.includes(name)) throw badRequest(`The backup contains "${name}", which a backup does not hold.`);
  }
  for (const name of TABLES) {
    if (!Array.isArray(tables[name])) throw badRequest(`The backup is missing its "${name}" list.`);
    tables[name].forEach((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw badRequest(`${name} entry ${i + 1} is not a record.`);
      }
    });
  }
  return tables;
}

/**
 * Saves the database as it is now, so a restore can be undone by hand. Written
 * next to the database, in the same volume, and the oldest are removed.
 */
async function keepCopy() {
  const folder = path.join(path.dirname(config.dbFile), 'backups');
  fs.mkdirSync(folder, { recursive: true });

  const name = `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  await db.query('VACUUM INTO @file', { file: path.join(folder, name) });

  const old = fs.readdirSync(folder).filter((f) => /^before-restore-.*\.db$/.test(f)).sort().reverse().slice(KEEP_COPIES);
  for (const file of old) fs.rmSync(path.join(folder, file), { force: true });

  return name;
}

/**
 * Replaces the data with the contents of a backup.
 *
 * Everything happens in one transaction: if any row is rejected, nothing is
 * changed. The activity log is replaced along with the rest, so after a restore
 * it reads as it did when the backup was made, plus a note about the restore.
 * The copy kept beforehand still has the old one.
 */
async function restore(file, req) {
  const tables = check(file);
  const copy = await keepCopy();

  const counts = {};
  const unknownUsers = new Set();
  let reassigned = 0;

  await db.transaction(async (run) => {
    const users = new Map((await run('SELECT id, username FROM users')).map((u) => [u.username.toLowerCase(), u.id]));

    // Children first, so nothing is deleted while something still points at it.
    for (const table of [...TABLES].reverse()) await run(`DELETE FROM ${table}`);
    // So new numbers carry on from the backup's, not from where the old data got to.
    await run(`DELETE FROM sqlite_sequence WHERE name IN (${TABLES.map((t) => `'${t}'`).join(', ')})`);

    for (const table of TABLES) {
      const link = USER_LINKS[table];

      // Column names go into the SQL text, which values must never do. These
      // come from the database itself, and every name in the file is checked
      // against them first.
      const allowed = new Set((await run(`SELECT name FROM pragma_table_info('${table}')`)).map((c) => c.name));
      if (link) {
        allowed.delete(link.column);
        allowed.add(link.name);
      }

      let number = 0;
      for (const source of tables[table]) {
        number += 1;
        const row = { ...source };

        for (const key of Object.keys(row)) {
          if (!allowed.has(key)) throw badRequest(`${table} entry ${number} has an unexpected field "${key}".`);
        }
        if (!Number.isInteger(row.id)) throw badRequest(`${table} entry ${number} has no id.`);

        if (link) {
          const name = row[link.name];
          delete row[link.name];
          const id = typeof name === 'string' ? users.get(name.toLowerCase()) : undefined;
          if (name && id === undefined) unknownUsers.add(name);

          if (id !== undefined) {
            row[link.column] = id;
          } else if (table === 'packages') {
            // Someone must be named as having prepared it. The administrator
            // doing the restore is the next best thing.
            row[link.column] = req.session.user.id;
            reassigned += 1;
          } else {
            row[link.column] = null; // the log keeps the name it was written with
          }
        }

        const keys = Object.keys(row);
        try {
          await run(
            `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => `@${k}`).join(', ')})`,
            row
          );
        } catch (err) {
          throw badRequest(`${table} entry ${number} was rejected: ${err.message}`);
        }
      }
      counts[table] = number;
    }

    const broken = await run('PRAGMA foreign_key_check');
    if (broken.length > 0) {
      throw badRequest(`The backup is inconsistent: ${broken[0].table} entry ${broken[0].rowid} points at something missing.`);
    }

    await activity.log(
      req,
      'database.restored',
      `Replaced all data from a backup made ${String(file.createdAt ?? 'at an unknown time').slice(0, 19).replace('T', ' ')}`,
      run
    );
  });

  return { counts, reassigned, unknownUsers: [...unknownUsers], copy, createdAt: file.createdAt ?? null };
}

module.exports = { create, restore };
