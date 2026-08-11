// Sign-in and sign-out request handling.
//
// No sign-in rules live here — those are in services/auth.service.js. This file
// only reads the request, calls the service, and decides what the browser sees.

const authService = require('./../services/auth.service');
const auditService = require('./../services/audit.service');
const config = require('./../config/env');
const logger = require('./../logger');
const { AppError } = require('./../errors');

function showLogin(req, res) {
  res.render('auth/login', {
    title: 'Sign in',
    values: {},
    errorMessage: null,
  });
}

async function login(req, res, next) {
  const { username, password } = req.body;

  try {
    const user = await authService.authenticate(username, password, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    // Where the user was trying to go before being sent to sign in.
    // Read before regenerating, because that discards the old session.
    const returnTo = req.session.returnTo;

    // Issue a brand-new session ID now that privileges have changed.
    //
    // Without this, an attacker who managed to fix a known session ID in the
    // victim's browser beforehand would still hold a valid ID once the victim
    // signed in — and would be signed in as them. This is session fixation.
    req.session.regenerate((regenerateErr) => {
      if (regenerateErr) return next(regenerateErr);

      req.session.user = user;

      // Persist before redirecting, so the session is definitely stored before
      // the browser makes its next request.
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        res.redirect(safeRedirectTarget(returnTo));
      });
    });
  } catch (err) {
    // A failed sign-in is an expected outcome, not a server fault: re-render
    // the form with a message rather than showing a full error page.
    if (err instanceof AppError && err.isExpected) {
      return res.status(err.status).render('auth/login', {
        title: 'Sign in',
        values: { username },
        errorMessage: err.message,
      });
    }
    next(err);
  }
}

async function logout(req, res, next) {
  const actor = auditService.actorFromRequest(req);

  try {
    if (actor.id) {
      await auditService.record(null, {
        actor,
        action: 'auth.logout',
        entityType: 'users',
        entityId: actor.id,
      });
    }
  } catch (err) {
    // Log it, but carry on and end the session anyway. Refusing to sign someone
    // out because a bookkeeping write failed would leave them authenticated on
    // a shared tablet — a worse outcome than a missing audit row.
    logger.error('Failed to record sign-out in the audit log', err);
  }

  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie(config.session.cookieName);
    res.redirect('/login');
  });
}

/**
 * Only allows redirects to a path on this site.
 *
 * `returnTo` comes from a URL the user visited, so treating it as trusted would
 * let a crafted link bounce someone to an external site immediately after
 * signing in — a convincing setup for a phishing page.
 */
function safeRedirectTarget(returnTo) {
  if (typeof returnTo !== 'string') return '/dashboard';
  // Must start with a single slash: "//evil.example" is a protocol-relative
  // URL that browsers treat as another origin.
  if (!returnTo.startsWith('/') || returnTo.startsWith('//')) return '/dashboard';
  return returnTo;
}

module.exports = { showLogin, login, logout };
