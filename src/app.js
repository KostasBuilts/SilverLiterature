// Express application assembly.
//
// Middleware order is deliberate and load-bearing. Each block below depends on
// the ones above it having already run:
//
//   1. security headers   — set before anything can produce a response
//   2. body parsing       — CSRF needs to read the submitted token from the body
//   3. session            — CSRF stores its expected token in the session
//   4. CSRF               — must guard state changes before any route sees them
//   5. routes
//   6. 404 + error handler — last, so they catch everything above
//
// Registering these out of order tends to fail quietly rather than loudly:
// CSRF placed before the body parser, for instance, would find no token on
// every POST and reject valid requests.

const path = require('path');
const express = require('express');
const session = require('express-session');

const config = require('./config/env');
const SqlServerSessionStore = require('./db/sessionStore');
const { securityHeaders, generalRateLimit } = require('./middleware/security');
const { csrfProtection } = require('./middleware/csrf');
const { attachUser } = require('./middleware/auth');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const dashboardRoutes = require('./routes/dashboard.routes');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Behind a reverse proxy (nginx, IIS, a cloud load balancer) this lets Express
// read the real client IP from X-Forwarded-For instead of seeing the proxy's.
// Rate limiting and audit records depend on that IP being the user's.
if (config.isProduction) {
  app.set('trust proxy', 1);
}

// 1. Security headers
app.use(securityHeaders);
app.use(generalRateLimit);

// Static assets are served before the session middleware: a stylesheet request
// has no reason to touch the database looking up a session.
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProduction ? '7d' : 0 }));

// 2. Body parsing. Limits are deliberately small — nothing here submits bulk data.
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(express.json({ limit: '100kb' }));

// 3. Session
app.use(
  session({
    name: config.session.cookieName,
    secret: config.session.secret,
    store: new SqlServerSessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true, // each request refreshes the idle timeout
    cookie: {
      httpOnly: true, // unreadable by page scripts, so XSS cannot steal it
      secure: config.session.cookieSecure, // HTTPS only
      sameSite: 'lax', // not sent on cross-site form posts
      maxAge: config.session.idleTimeoutMs,
    },
  })
);

// 4. CSRF, then make the user available to every view.
app.use(csrfProtection);
app.use(attachUser);

// 5. Routes
app.use(authRoutes);
app.use(dashboardRoutes);

// 6. Anything unmatched is a 404; everything thrown ends at errorHandler.
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
