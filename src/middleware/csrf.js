// CSRF protection using the synchronizer token pattern.
//
// The attack: while you are signed in here, a page on some other site can
// silently submit a form to our server. The browser attaches your session
// cookie automatically, so without a defence that forged request would look
// genuine and succeed.
//
// The defence: every page we render embeds a random token that is also held in
// your server-side session. A state-changing request must present a matching
// token. A page on another site cannot read your session, so it cannot produce
// the right value.
//
// docs/06_Security.md named the `csrf-csrf` package (a double-submit-cookie
// implementation). We use the synchronizer pattern instead because this
// application already has server-side sessions, which is precisely the case
// synchronizer tokens are meant for — double-submit exists mainly for stateless
// apps that have nowhere to keep the expected value. Same protection, one fewer
// dependency. Flagged for review; docs/06_Security.md needs updating to match.

const crypto = require('crypto');
const { ForbiddenError } = require('./../errors');

// Requests that only read data cannot change anything, so they are exempt.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function csrfProtection(req, res, next) {
  if (!req.session) {
    return next(new Error('csrfProtection requires the session middleware to run first'));
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  // Exposed to every EJS view as `csrfToken`, so forms can embed it without
  // each controller having to remember to pass it through.
  res.locals.csrfToken = req.session.csrfToken;

  if (SAFE_METHODS.has(req.method)) return next();

  const submitted = String(req.body?._csrf ?? req.get('x-csrf-token') ?? '');
  const expected = req.session.csrfToken;

  if (!isEqual(submitted, expected)) {
    return next(new ForbiddenError('Your session has expired or the form is no longer valid. Please reload the page and try again.'));
  }

  next();
}

/**
 * Compares two tokens in constant time.
 *
 * A plain `===` returns as soon as it finds a differing character, and that
 * timing difference can leak the token one character at a time. timingSafeEqual
 * always takes the same time regardless of where the strings differ.
 */
function isEqual(a, b) {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  // timingSafeEqual throws on length mismatch, so check length first — the
  // length of a token is not secret.
  if (bufferA.length !== bufferB.length) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
}

module.exports = { csrfProtection };
