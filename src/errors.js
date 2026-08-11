// Typed application errors.
//
// Services throw these instead of returning null/false/ad-hoc error objects.
// That keeps every controller down to a single `try { ... } catch (err) { next(err) }`,
// and lets one central error handler decide the HTTP status — see
// src/middleware/errorHandler.js and docs/07_Development_Guidelines.md.

class AppError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
    // Marks errors we raised deliberately, as opposed to unexpected crashes.
    // The error handler shows these messages to the user; anything else gets
    // a generic message so internals are never leaked (docs/06_Security.md).
    this.isExpected = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Request validation failed', details) {
    super(message, { status: 400, code: 'VALIDATION_ERROR', details });
  }
}

class NotAuthenticatedError extends AppError {
  constructor(message = 'You must be signed in to do that') {
    super(message, { status: 401, code: 'NOT_AUTHENTICATED' });
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to do that') {
    super(message, { status: 403, code: 'FORBIDDEN' });
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Not found', code = 'NOT_FOUND') {
    super(message, { status: 404, code });
  }
}

class ConflictError extends AppError {
  constructor(message = 'That conflicts with the current state', code = 'CONFLICT') {
    super(message, { status: 409, code });
  }
}

module.exports = {
  AppError,
  ValidationError,
  NotAuthenticatedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
};
