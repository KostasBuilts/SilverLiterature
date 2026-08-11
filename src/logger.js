// Operational logging (errors, startup, shutdown, slow queries).
//
// This is deliberately NOT the audit trail. The audit_log table records what
// users did to business records and is queryable by admins; this logger records
// what the software did, for engineers. Two audiences, two mechanisms.
// See docs/06_Security.md.

const winston = require('winston');
const config = require('./config/env');

// Fields that must never reach a log file, at any nesting level.
const REDACTED_KEYS = new Set(['password', 'passwordHash', 'password_hash', 'token', 'csrfToken', 'sessionId', 'session_id', 'secret']);

const redact = winston.format((info) => {
  const scrub = (value, depth = 0) => {
    if (depth > 6 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
    const output = {};
    for (const [key, val] of Object.entries(value)) {
      output[key] = REDACTED_KEYS.has(key) ? '[REDACTED]' : scrub(val, depth + 1);
    }
    return output;
  };
  return scrub(info);
});

const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(winston.format.timestamp(), redact(), winston.format.errors({ stack: true }), winston.format.json()),
  transports: [
    new winston.transports.Console({
      // Human-readable in development, structured JSON in production where
      // logs are more likely to be shipped somewhere and parsed.
      format: config.isProduction
        ? winston.format.json()
        : winston.format.combine(winston.format.colorize(), winston.format.simple()),
    }),
  ],
});

module.exports = logger;
