// Centralized, validated access to environment variables.
//
// Every other module reads configuration from here rather than touching
// process.env directly. That gives us one place where a missing or malformed
// setting is caught, at startup, with a clear message — instead of surfacing
// as a confusing failure deep inside a request three hours later.

require('dotenv').config();

/** Reads a required variable, or collects an error if it is missing. */
function required(key, errors) {
  const value = process.env[key];
  if (value === undefined || value === '') {
    errors.push(`Missing required environment variable: ${key}`);
    return undefined;
  }
  return value;
}

/** Reads an optional variable, falling back to a default. */
function optional(key, fallback) {
  const value = process.env[key];
  return value === undefined || value === '' ? fallback : value;
}

/** Interprets a variable as a boolean. Only the exact string 'true' is true. */
function asBoolean(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return value === 'true';
}

function asInteger(value, fallback, key, errors) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    errors.push(`Environment variable ${key} must be a whole number (got "${value}")`);
    return fallback;
  }
  return parsed;
}

function load() {
  const errors = [];

  const nodeEnv = optional('NODE_ENV', 'development');
  const isProduction = nodeEnv === 'production';

  const config = {
    nodeEnv,
    isProduction,
    port: asInteger(process.env.PORT, 3000, 'PORT', errors),
    logLevel: optional('LOG_LEVEL', 'info'),

    db: {
      server: required('DB_SERVER', errors),
      port: asInteger(process.env.DB_PORT, 1433, 'DB_PORT', errors),
      database: required('DB_NAME', errors),
      user: required('DB_USER', errors),
      password: required('DB_PASSWORD', errors),
      options: {
        encrypt: asBoolean(process.env.DB_ENCRYPT, true),
        trustServerCertificate: asBoolean(process.env.DB_TRUST_SERVER_CERTIFICATE, false),
      },
    },

    session: {
      secret: required('SESSION_SECRET', errors),
      // Idle timeout. A shared tablet at a literature counter should not stay
      // logged in indefinitely if someone walks away from it.
      idleTimeoutMs: asInteger(process.env.SESSION_IDLE_MINUTES, 30, 'SESSION_IDLE_MINUTES', errors) * 60 * 1000,
      // Secure cookies require HTTPS. Defaults to on in production, and must be
      // explicitly disabled for plain-HTTP local development.
      cookieSecure: asBoolean(process.env.COOKIE_SECURE, isProduction),
      cookieName: optional('COOKIE_NAME', 'sl.sid'),
    },

    security: {
      bcryptCostFactor: asInteger(process.env.BCRYPT_COST_FACTOR, 12, 'BCRYPT_COST_FACTOR', errors),
      // Account lockout after repeated failed logins, independent of IP-based
      // rate limiting, so a distributed attack on one account is also blunted.
      maxFailedLogins: asInteger(process.env.MAX_FAILED_LOGINS, 5, 'MAX_FAILED_LOGINS', errors),
      lockoutMinutes: asInteger(process.env.LOCKOUT_MINUTES, 15, 'LOCKOUT_MINUTES', errors),
    },
  };

  if (config.security.bcryptCostFactor < 12) {
    errors.push('BCRYPT_COST_FACTOR must be at least 12 (see docs/06_Security.md)');
  }

  if (isProduction && !config.session.cookieSecure) {
    errors.push('COOKIE_SECURE cannot be false in production — session cookies would be sent over plain HTTP');
  }

  if (errors.length > 0) {
    // Fail fast and loudly. A half-configured app that starts anyway is worse
    // than one that refuses to start and tells you exactly what is wrong.
    const message = ['Configuration error(s):', ...errors.map((e) => `  - ${e}`), '', 'Copy .env.example to .env and fill in the missing values.'].join(
      '\n'
    );
    throw new Error(message);
  }

  return config;
}

module.exports = load();
