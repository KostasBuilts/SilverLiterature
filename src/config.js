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

// HTTPS is on when both a key and a certificate are given. See README-SSL.md
// for how to make one and get Firefox to accept it.
const sslKeyFile = process.env.SSL_KEY_FILE || '';
const sslCertFile = process.env.SSL_CERT_FILE || '';
const useHttps = Boolean(sslKeyFile && sslCertFile);

module.exports = {
  isProduction,
  useHttps,
  port: Number(process.env.PORT) || 3000,

  ssl: { keyFile: sslKeyFile, certFile: sslCertFile },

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
  // A cookie marked Secure is only ever sent over HTTPS. Setting it while
  // serving plain HTTP means the browser withholds it and nobody can sign in,
  // so it follows whether TLS is actually switched on.
  cookieSecure: useHttps,

  bcryptRounds: 12,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
};
