// Security headers and rate limiting, applied globally in app.js.
// Rationale for each control is in docs/06_Security.md.

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

/**
 * HTTP security headers.
 *
 * The Content Security Policy tells the browser which sources it is allowed to
 * load code, styles and images from. Because it lists no 'unsafe-inline', any
 * <script> written directly into a page will simply not run — which is exactly
 * why every view keeps its JavaScript in an external file under public/js/
 * (see docs/Junior_Engineer/06_Frontend_Implementation.md).
 */
const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"], // clickjacking: refuse to be embedded in a frame
      formAction: ["'self'"],
      baseUri: ["'self'"],
    },
  },
  referrerPolicy: { policy: 'same-origin' },
});

/** Broad abuse protection. Generous enough that normal counter work never trips it. */
const generalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Strict limit on sign-in attempts, to blunt password guessing from one source.
 *
 * This is per-IP. It works alongside the per-account lockout in
 * auth.service.js, which catches a distributed attack spread across many IPs
 * that this limiter alone would miss.
 */
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});

module.exports = { securityHeaders, generalRateLimit, loginRateLimit };
