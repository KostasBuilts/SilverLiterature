// Signing in and out.

const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('./../auth');
const { AppError } = require('./../errors');

const router = express.Router();

// Slows down password guessing from one computer. The per-account lockout in
// auth.js covers the case where the guesses come from many.
const limitAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: 'Too many sign-in attempts. Please wait a few minutes.',
});

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('login', { title: 'Sign in', username: '', error: null });
});

router.post('/login', limitAttempts, async (req, res, next) => {
  const { username = '', password = '' } = req.body;

  try {
    const user = await auth.signIn(username.trim(), password);

    // Where they were headed before being sent here. Read it now, because
    // starting a new session below discards it.
    const returnTo = safePath(req.session.returnTo);

    // Give the browser a brand new session ID now that they are signed in. If
    // someone had managed to plant a known ID beforehand, it stops working at
    // this moment rather than becoming a way into the account.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = user;
      req.session.save((saveErr) => (saveErr ? next(saveErr) : res.redirect(returnTo)));
    });
  } catch (err) {
    // A wrong password is an ordinary outcome, not a breakage: show the form
    // again with a message rather than an error page.
    if (err instanceof AppError) {
      return res.status(err.status).render('login', {
        title: 'Sign in',
        username,
        error: err.message,
      });
    }
    next(err);
  }
});

router.post('/logout', auth.requireLogin, (req, res, next) => {
  req.session.destroy((err) => (err ? next(err) : res.redirect('/login')));
});

// Only allow redirects back into this app. `returnTo` comes from a URL someone
// visited, so a crafted link could otherwise bounce them to another site the
// instant they sign in — a convincing setup for a fake login page.
function safePath(path) {
  if (typeof path !== 'string') return '/';
  // Must start with a single slash: "//example.com" is another site.
  if (!path.startsWith('/') || path.startsWith('//')) return '/';
  return path;
}

module.exports = router;
