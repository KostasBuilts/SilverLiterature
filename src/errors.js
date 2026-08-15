// Errors we raise on purpose, as opposed to genuine bugs.
//
// Anything created here carries an HTTP status and a message safe to show the
// user. Everything else that reaches the error handler is treated as a fault
// and shown as a generic message, so internal details never leak.

class AppError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.expected = true;
  }
}

const badRequest = (message) => new AppError(message, 400);
const forbidden = (message = 'You do not have permission to do that.') => new AppError(message, 403);
const notFound = (message = 'That page does not exist.') => new AppError(message, 404);
const conflict = (message) => new AppError(message, 409);

module.exports = { AppError, badRequest, forbidden, notFound, conflict };
