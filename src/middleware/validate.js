// Turns express-validator results into a ValidationError.
//
// Routes declare what valid input looks like; this runs after those checks and
// stops the request before the controller if anything failed. Controllers can
// therefore assume their input has already been shape-checked.

const { validationResult } = require('express-validator');
const { ValidationError } = require('./../errors');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  // Collapse to one message per field — enough for the user to fix the form
  // without exposing which internal rule rejected it.
  const fields = {};
  for (const error of result.array()) {
    const field = error.path ?? error.param ?? 'form';
    if (!fields[field]) fields[field] = error.msg;
  }

  next(new ValidationError('Please correct the highlighted fields.', fields));
}

module.exports = { validate };
