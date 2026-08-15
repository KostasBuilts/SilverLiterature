// Cross-site request protection, and what happens when something goes wrong.

const crypto = require('crypto');
const config = require('./config');
const { AppError, notFound, forbidden } = require('./errors');

// ---------------------------------------------------------------------------
// Cross-site request forgery
// ---------------------------------------------------------------------------
// While you are signed in here, a page on another site can quietly submit a
// form to this app. The browser attaches your session cookie by itself, so the
// request would look genuine.
//
// So every page we render carries a random token that is also kept in your
// session, and anything that changes data must send it back. Another site
// cannot read your session, so it cannot produce the right token.

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

function csrf(req, res, next) {
  if (!req.session.token) {
    req.session.token = crypto.randomBytes(32).toString('hex');
  }
  // Available to every page as `token`, so forms can include it.
  res.locals.token = req.session.token;

  // Reading a page changes nothing, so nothing to check.
  if (READ_ONLY.has(req.method)) return next();

  const sent = String(req.body?._token ?? req.get('x-csrf-token') ?? '');
  if (!sameToken(sent, req.session.token)) {
    return next(forbidden('This form has expired. Please reload the page and try again.'));
  }
  next();
}

// Compares without giving away, through how long it takes, how much of the
// token was correct.
function sameToken(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** No route matched the URL. */
function missing(req, res, next) {
  next(notFound());
}

/** The last thing registered in app.js. Every error ends up here. */
// eslint-disable-next-line no-unused-vars -- Express needs all four arguments
function onError(err, req, res, next) {
  const expected = err instanceof AppError;
  const status = expected ? err.status : 500;

  // A short code shown to the user and printed in the log, so a report of
  // "I got an error" can be matched to the exact entry.
  const reference = crypto.randomBytes(4).toString('hex');

  if (status >= 500) {
    console.error(`[${reference}] ${req.method} ${req.originalUrl}`, err);
  }

  // Real faults get a vague message: the details would tell an attacker how the
  // app is built. Errors we raised ourselves already have wording meant to be
  // read.
  const message = expected ? err.message : 'Something went wrong. Please try again.';

  res.status(status).render('error', {
    title: status === 404 ? 'Page not found' : 'Something went wrong',
    message,
    reference,
    stack: config.isProduction ? null : err.stack,
  });
}

module.exports = { csrf, missing, onError };
