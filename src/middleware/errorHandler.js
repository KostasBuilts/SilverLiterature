// Centralized error handling — the last middleware registered in app.js.
//
// Every error, from any layer, ends up here. The client gets a message it can
// act on; the details (stack trace, SQL text, file paths) go to the logs only.
// Leaking those to the browser hands an attacker a map of the system, so this
// boundary matters — see docs/06_Security.md.

const crypto = require('crypto');
const logger = require('./../logger');
const config = require('./../config/env');
const { AppError, NotFoundError } = require('./../errors');

/** 404 handler for URLs that matched no route. Registered before this handler. */
function notFoundHandler(req, res, next) {
  next(new NotFoundError('That page does not exist.'));
}

function errorHandler(err, req, res, next) {
  // Express delegates to its built-in handler if a response has already begun.
  if (res.headersSent) return next(err);

  const isExpected = err instanceof AppError && err.isExpected;
  const status = isExpected ? err.status : 500;

  // A short ID printed to the user and attached to the log entry, so someone
  // reporting "I saw an error" can be matched to the exact log line.
  const reference = crypto.randomBytes(4).toString('hex');

  const logContext = {
    reference,
    status,
    method: req.method,
    url: req.originalUrl,
    userId: req.session?.user?.id ?? null,
  };

  if (status >= 500) {
    logger.error(err.message, { ...logContext, stack: err.stack });
  } else {
    logger.warn(err.message, logContext);
  }

  // Unexpected failures get a generic message. Deliberate ones (validation,
  // permissions, conflicts) carry messages written to be shown.
  const message = isExpected ? err.message : 'Something went wrong on our end. Please try again.';
  const code = isExpected ? err.code : 'INTERNAL_ERROR';

  if (wantsJson(req)) {
    return res.status(status).json({
      error: {
        code,
        message,
        ...(err.details ? { fields: err.details } : {}),
        reference,
      },
    });
  }

  res.status(status).render('error', {
    title: titleFor(status),
    status,
    message,
    reference,
    // Stack traces are available while developing, never in production.
    stack: config.isProduction ? null : err.stack,
  });
}

function wantsJson(req) {
  return req.originalUrl.startsWith('/api/') || req.xhr || req.accepts(['html', 'json']) === 'json';
}

function titleFor(status) {
  if (status === 404) return 'Page not found';
  if (status === 403) return 'Not permitted';
  if (status === 401) return 'Sign in required';
  if (status === 400) return 'Check your input';
  if (status === 409) return 'Conflict';
  return 'Something went wrong';
}

module.exports = { errorHandler, notFoundHandler };
