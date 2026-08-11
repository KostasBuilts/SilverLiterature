// Sign-in / sign-out routes.
//
// Routes stay thin: a path, its middleware, and one controller call. Reading
// this file should tell you who can reach each endpoint and what input it
// accepts, without opening the controller.

const express = require('express');
const { body } = require('express-validator');

const authController = require('./../controllers/auth.controller');
const { validate } = require('./../middleware/validate');
const { requireAuth, redirectIfAuthenticated } = require('./../middleware/auth');
const { loginRateLimit } = require('./../middleware/security');

const router = express.Router();

router.get('/login', redirectIfAuthenticated, authController.showLogin);

router.post(
  '/login',
  redirectIfAuthenticated,
  loginRateLimit,
  [
    // Length caps keep absurd input from reaching bcrypt at all. Note the
    // password is not trimmed or normalised — it is checked exactly as typed.
    body('username').isString().trim().notEmpty().withMessage('Enter your username').isLength({ max: 50 }),
    body('password').isString().notEmpty().withMessage('Enter your password').isLength({ max: 200 }),
  ],
  validate,
  authController.login
);

router.post('/logout', requireAuth, authController.logout);

module.exports = router;
