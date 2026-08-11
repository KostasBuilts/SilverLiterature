// Sign-in rules: password verification, account lockout, and what the rest of
// the app is allowed to know about a signed-in user.
//
// This module knows nothing about HTTP. It takes a username and password and
// either returns a user or throws. That is what lets the rules be tested
// directly, without a browser or a running server (docs/09_Testing.md).

const bcrypt = require('bcrypt');
const config = require('./../config/env');
const userRepository = require('./../models/user.repository');
const auditService = require('./audit.service');
const logger = require('./../logger');
const { ValidationError, ForbiddenError } = require('./../errors');

// One message for every sign-in failure, whatever the real cause.
//
// Saying "no such user" would let anyone probe which usernames exist, and
// "wrong password" would confirm one they had guessed. Both leak information
// worth more to an attacker than the small convenience they offer a user who
// mistyped something.
const GENERIC_FAILURE = 'Incorrect username or password.';

// A real hash, computed once on first use, of a value nobody will ever submit.
//
// It exists so an unknown username costs the same time as a known one. Without
// it, "no such user" would return immediately while "wrong password" spent
// ~300ms hashing, and that difference alone tells an attacker which usernames
// are real. Comparing against a genuine hash is what makes the timing match —
// bcrypt rejects a malformed one straight away, which would defeat the point.
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash('timing-equalisation-placeholder', config.security.bcryptCostFactor);
  }
  return dummyHashPromise;
}

/**
 * Verifies credentials and returns the user record to store in the session.
 *
 * @throws {ValidationError} credentials are wrong (deliberately vague)
 * @throws {ForbiddenError} the account is locked or deactivated
 */
async function authenticate(username, password, requestContext = {}) {
  const user = await userRepository.findByUsername(username);

  if (!user) {
    await bcrypt.compare(password, await getDummyHash());
    throw new ValidationError(GENERIC_FAILURE);
  }

  if (!user.isActive) {
    throw new ForbiddenError('This account has been deactivated. Please contact an administrator.');
  }

  if (isLocked(user)) {
    throw new ForbiddenError('This account is temporarily locked after repeated failed sign-in attempts. Please try again shortly.');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);

  if (!passwordMatches) {
    await handleFailedAttempt(user, requestContext);
    throw new ValidationError(GENERIC_FAILURE);
  }

  await userRepository.recordSuccessfulLogin(user.id);

  await auditService.record(null, {
    actor: { id: user.id, congregationId: user.congregationId, ...requestContext },
    action: 'auth.login',
    entityType: 'users',
    entityId: user.id,
  });

  return toSessionUser(user);
}

/**
 * Counts a failed attempt and locks the account once the threshold is reached.
 *
 * This is per-account, so it still bites when an attacker spreads guesses
 * across many IP addresses to slip past the per-IP rate limiter in
 * middleware/security.js. The two controls cover each other's blind spots.
 */
async function handleFailedAttempt(user, requestContext) {
  const attempts = await userRepository.recordFailedLogin(user.id);

  if (attempts >= config.security.maxFailedLogins) {
    const lockedUntil = new Date(Date.now() + config.security.lockoutMinutes * 60 * 1000);
    await userRepository.lockAccount(user.id, lockedUntil);

    logger.warn('Account locked after repeated failed sign-in attempts', {
      userId: user.id,
      lockedUntil,
    });

    await auditService.record(null, {
      actor: { id: user.id, congregationId: user.congregationId, ...requestContext },
      action: 'auth.account_locked',
      entityType: 'users',
      entityId: user.id,
      after: { lockedUntil, failedAttempts: attempts },
    });
  }
}

function isLocked(user) {
  return Boolean(user.lockedUntil) && new Date(user.lockedUntil) > new Date();
}

/**
 * Narrows a database row to the fields safe to keep in a session.
 *
 * The password hash must never travel beyond this module — copying the whole
 * row into the session would put it one careless `<%= %>` away from a page.
 */
function toSessionUser(user) {
  return {
    id: user.id,
    congregationId: user.congregationId,
    roleId: user.roleId,
    roleName: user.roleName,
    username: user.username,
    fullName: user.fullName,
  };
}

/** Hashes a new password. Used when creating or resetting an account. */
async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, config.security.bcryptCostFactor);
}

module.exports = { authenticate, hashPassword, toSessionUser };
