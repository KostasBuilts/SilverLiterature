// Settings, read once from the .env file at startup.

require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) {
    // Stopping here, with the name of the missing setting, beats starting up
    // and failing later with something that looks unrelated.
    throw new Error(`Missing ${name} in .env — copy .env.example and fill it in.`);
  }
  return value;
}

const isProduction = process.env.NODE_ENV === 'production';

module.exports = {
  isProduction,
  port: Number(process.env.PORT) || 3000,

  db: {
    server: required('DB_SERVER'),
    port: Number(process.env.DB_PORT) || 1433,
    database: required('DB_NAME'),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    options: {
      encrypt: process.env.DB_ENCRYPT !== 'false',
      // Only for a local server using a self-signed certificate.
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE === 'true',
    },
  },

  sessionSecret: required('SESSION_SECRET'),
  sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES) || 30,
  // Send the session cookie over HTTPS only. Off locally, since local
  // development runs on plain HTTP and the cookie would never arrive.
  cookieSecure: isProduction,

  bcryptRounds: 12,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
};
