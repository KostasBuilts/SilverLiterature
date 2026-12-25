// Signing in, and the guards that keep pages private.

const bcrypt = require('bcrypt');
const config = require('./config');
const db = require('./db');
const { badRequest, forbidden } = require('./errors');

// Every failed sign-in says the same thing, whatever went wrong. "No such user"
// would let anyone test which usernames exist, and "wrong password" would
// confirm one they had guessed.
const FAILED = 'Incorrect username or password.';

// A real hash of a value nobody will submit, worked out once on first use.
//
// It is here so an unknown username takes as long as a real one. Without it,
// a missing user would return instantly while a real user spent a moment
// hashing, and that gap alone reveals which usernames are genuine. It has to be
// a valid hash: bcrypt rejects a malformed one immediately, which would put the
// gap right back.
let decoyHash = null;
function getDecoyHash() {
  if (!decoyHash) decoyHash = bcrypt.hash('decoy', config.bcryptRounds);
  return decoyHash;
}

/**
 * Checks a username and password.
 *
 * Returns the details to keep in the session, or throws with a message the
 * sign-in page can show.
 */
async function signIn(username, password) {
  const [user] = await db.query(
    `SELECT id, username, full_name AS fullName, role, password_hash AS passwordHash,
            is_active AS isActive, locked_until AS lockedUntil
     FROM users WHERE username = @username`,
    { username }
  );

  if (!user) {
    await bcrypt.compare(password, await getDecoyHash());
    throw badRequest(FAILED);
  }

  if (!user.isActive) {
    throw forbidden('This account has been turned off. Ask an administrator.');
  }

  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    throw forbidden('Too many failed attempts. Try again in a few minutes.');
  }

  if (!(await bcrypt.compare(password, user.passwordHash))) {
    await countFailure(user.id);
    throw badRequest(FAILED);
  }

  await db.query(
    `UPDATE users
     SET failed_login_attempts = 0, locked_until = NULL, last_login_at = @now
     WHERE id = @id`,
    { id: user.id, now: new Date() }
  );

  return { id: user.id, username: user.username, fullName: user.fullName, role: user.role };
}

/**
 * Counts a failed attempt and locks the account once there have been too many.
 *
 * This is per account rather than per computer, so it still applies when
 * guesses are spread across many machines to slip past the rate limit.
 */
async function countFailure(userId) {
  // Reading the new total from the UPDATE itself, rather than with a separate
  // SELECT afterwards, means two simultaneous failures cannot both read the
  // same old number and undercount.
  const [row] = await db.query(
    `UPDATE users SET failed_login_attempts = failed_login_attempts + 1
     WHERE id = @id
     RETURNING failed_login_attempts AS attempts`,
    { id: userId }
  );

  if (row && row.attempts >= config.maxFailedLogins) {
    await db.query(
      `UPDATE users SET locked_until = @until, failed_login_attempts = 0 WHERE id = @id`,
      { id: userId, until: new Date(Date.now() + config.lockoutMinutes * 60 * 1000) }
    );
  }
}

function hashPassword(password) {
  return bcrypt.hash(password, config.bcryptRounds);
}

// ---------------------------------------------------------------------------
// Guards — put these in front of a route to control who may reach it.
// ---------------------------------------------------------------------------

/** Everything except the sign-in page needs this. */
function requireLogin(req, res, next) {
  if (req.session.user) return next();

  if (req.method === 'GET') {
    // Come back here after signing in. Pages only: a browser also asks for
    // /favicon.ico by itself, and that would be a dead end to return to.
    if (req.get('accept')?.includes('text/html')) req.session.returnTo = req.originalUrl;
    return res.redirect('/login');
  }
  next(forbidden('Please sign in again.'));
}

/** For pages only administrators may open, such as managing users. */
function requireAdmin(req, res, next) {
  if (req.session.user?.role === 'admin') return next();
  next(forbidden());
}

module.exports = { signIn, hashPassword, requireLogin, requireAdmin };
