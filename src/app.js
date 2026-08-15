// Puts the web application together.
//
// The order below matters, because each step relies on the ones before it:
// forms have to be read before the CSRF token in them can be checked, and the
// session has to exist before there is anywhere to compare that token against.

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const config = require('./config');
const { SqlServerStore, removeExpired } = require('./sessionStore');
const { csrf, missing, onError } = require('./middleware');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Behind a proxy this makes req.ip the visitor's address rather than the
// proxy's, which the rate limiter depends on.
if (config.isProduction) app.set('trust proxy', 1);

// Security headers. The content policy allows scripts and styles only from this
// app, and blocks anything written directly into a page — which is why all
// JavaScript lives in files under public/.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"], // refuse to be embedded in another page
      },
    },
  })
);

// Stylesheets and images. Before the session, so serving a file never needs a
// database lookup.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Read submitted forms. `extended` lets a form send grouped fields such as
// quantity[12], which the package screen uses to tie a quantity to its issue.
// The size limit is small because nothing here submits bulk data.
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

app.use(
  session({
    name: 'silverliterature',
    secret: config.sessionSecret,
    store: new SqlServerStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true, // each request pushes the timeout back
    cookie: {
      httpOnly: true, // scripts on the page cannot read it
      secure: config.cookieSecure, // HTTPS only
      sameSite: 'lax', // not sent when another site posts a form here
      maxAge: config.sessionIdleMinutes * 60 * 1000,
    },
  })
);

app.use(csrf);

// Make the signed-in user available to every page.
app.use((req, res, next) => {
  res.locals.user = req.session.user ?? null;
  next();
});

app.use(require('./routes/auth'));
app.use(require('./routes/home'));
app.use(require('./routes/households'));
app.use(require('./routes/publications'));
app.use(require('./routes/shipments'));
app.use(require('./routes/packages'));
app.use(require('./routes/stock'));

app.use(missing);
app.use(onError);

// Tidy away sessions that have already expired.
setInterval(() => removeExpired().catch((err) => console.error('Session cleanup failed', err)), 60 * 60 * 1000).unref();

module.exports = app;
