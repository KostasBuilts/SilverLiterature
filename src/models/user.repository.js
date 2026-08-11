// All SQL for the `users` table.
//
// Repositories know how to read and write one table. They hold no business
// rules — deciding whether a sign-in should be allowed belongs in
// services/auth.service.js, not here.

const db = require('./../db/pool');

// Soft-deleted users are excluded everywhere by default. Deactivating an
// account must not erase the shipments and packages attributed to it, so rows
// are marked with `deleted_at` rather than removed (docs/03_Database_Design.md).
const ACTIVE_ONLY = 'u.deleted_at IS NULL';

const SELECT_COLUMNS = `
    u.id,
    u.congregation_id      AS congregationId,
    u.role_id              AS roleId,
    r.name                 AS roleName,
    u.username,
    u.email,
    u.password_hash        AS passwordHash,
    u.full_name            AS fullName,
    u.is_active            AS isActive,
    u.failed_login_attempts AS failedLoginAttempts,
    u.locked_until         AS lockedUntil,
    u.last_login_at        AS lastLoginAt`;

async function findByUsername(username) {
  const rows = await db.query(
    `SELECT ${SELECT_COLUMNS}
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.username = @username AND ${ACTIVE_ONLY};`,
    { username }
  );
  return rows[0] ?? null;
}

async function findById(id) {
  const rows = await db.query(
    `SELECT ${SELECT_COLUMNS}
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = @id AND ${ACTIVE_ONLY};`,
    { id }
  );
  return rows[0] ?? null;
}

/**
 * Increments the failed-attempt counter and returns the new total.
 *
 * The read is part of the UPDATE rather than a separate SELECT afterwards, so
 * two simultaneous failed attempts cannot both read the same "before" value and
 * undercount — which would let an attacker stay under the lockout threshold.
 */
async function recordFailedLogin(id) {
  const rows = await db.query(
    `UPDATE users
     SET failed_login_attempts = failed_login_attempts + 1,
         updated_at = SYSUTCDATETIME()
     OUTPUT inserted.failed_login_attempts AS failedLoginAttempts
     WHERE id = @id;`,
    { id }
  );
  return rows[0]?.failedLoginAttempts ?? 0;
}

/** Locks an account until the given time, and resets the attempt counter. */
async function lockAccount(id, lockedUntil) {
  await db.query(
    `UPDATE users
     SET locked_until = @lockedUntil,
         failed_login_attempts = 0,
         updated_at = SYSUTCDATETIME()
     WHERE id = @id;`,
    { id, lockedUntil }
  );
}

/** Clears failure state and stamps the sign-in time, after a successful login. */
async function recordSuccessfulLogin(id) {
  await db.query(
    `UPDATE users
     SET failed_login_attempts = 0,
         locked_until = NULL,
         last_login_at = SYSUTCDATETIME(),
         updated_at = SYSUTCDATETIME()
     WHERE id = @id;`,
    { id }
  );
}

async function insert({ congregationId, roleId, username, email, passwordHash, fullName }) {
  const rows = await db.query(
    `INSERT INTO users (congregation_id, role_id, username, email, password_hash, full_name)
     OUTPUT inserted.id
     VALUES (@congregationId, @roleId, @username, @email, @passwordHash, @fullName);`,
    { congregationId, roleId, username, email: email ?? null, passwordHash, fullName }
  );
  return rows[0].id;
}

/** Removes every stored session for one user (e.g. after deactivating them). */
async function deleteSessionsFor(userId) {
  await db.query('DELETE FROM sessions WHERE user_id = @userId;', { userId });
}

module.exports = {
  findByUsername,
  findById,
  recordFailedLogin,
  lockAccount,
  recordSuccessfulLogin,
  insert,
  deleteSessionsFor,
};
