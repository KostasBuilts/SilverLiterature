// Authentication and role guards.
//
// Authorization is declared at the route layer, never checked ad hoc inside a
// controller body — so the access level of every route is visible by reading
// the route file alone. See docs/04_API_Design.md.

const { NotAuthenticatedError, ForbiddenError } = require('./../errors');

/** Makes the signed-in user available to every view as `currentUser`. */
function attachUser(req, res, next) {
  res.locals.currentUser = req.session?.user ?? null;
  next();
}

/** Rejects anyone who is not signed in. */
function requireAuth(req, res, next) {
  if (!req.session?.user) {
    // For a normal page request, send the user to sign in and remember where
    // they were headed. For a fetch/JSON call, return an error the caller can
    // handle without following a redirect it did not expect.
    if (req.accepts('html') && req.method === 'GET') {
      req.session.returnTo = req.originalUrl;
      return res.redirect('/login');
    }
    return next(new NotAuthenticatedError());
  }
  next();
}

/**
 * Restricts a route to the given roles.
 *
 * `admin` is not automatically granted every `assistant` route — each route
 * lists exactly who may reach it, so widening access is always a visible,
 * deliberate edit rather than a side effect of a role hierarchy.
 *
 *   router.post('/inventory/adjustments', requireRole('admin'), ...)
 */
function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    const user = req.session?.user;
    if (!user) return next(new NotAuthenticatedError());
    if (!allowedRoles.includes(user.roleName)) {
      return next(new ForbiddenError());
    }
    next();
  };
}

/** Sends an already-signed-in user away from pages like /login. */
function redirectIfAuthenticated(req, res, next) {
  if (req.session?.user) return res.redirect('/dashboard');
  next();
}

module.exports = { attachUser, requireAuth, requireRole, redirectIfAuthenticated };
