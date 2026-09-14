// Keeps sessions in the `sessions` table.
//
// The browser only ever holds a random ID; the actual signed-in details stay on
// the server, where nobody can edit them. Sessions also survive a restart, so
// nobody is signed out when the app is redeployed.
//
// express-session expects a class with these four methods.

const session = require('express-session');
const db = require('./db');

class SqlServerStore extends session.Store {
  get(sid, done) {
    db.query('SELECT data, expires FROM sessions WHERE session_id = :sid', { sid })
      .then(([row]) => {
        if (!row) return done(null, null);
        if (new Date(row.expires) < new Date()) {
          // Past its expiry: clear it out and report nobody signed in.
          return this.destroy(sid, () => done(null, null));
        }
        done(null, row.data ? JSON.parse(row.data) : null);
      })
      .catch(done);
  }

  set(sid, data, done) {
    // Inserts, or updates the row that is already there, in one statement.
    // Doing it as a SELECT and then an INSERT would let two requests for the
    // same session both look, both find nothing, and both try to insert.
    db.query(
      `INSERT INTO sessions (session_id, expires, data, user_id)
       VALUES (:sid, :expires, :data, :userId)
       ON DUPLICATE KEY UPDATE
         expires = VALUES(expires), data = VALUES(data), user_id = VALUES(user_id)`,
      {
        sid,
        expires: expiryOf(data),
        data: JSON.stringify(data),
        // Stored separately so an admin can sign out one person everywhere.
        userId: data?.user?.id ?? null,
      }
    )
      .then(() => done(null))
      .catch(done);
  }

  destroy(sid, done) {
    db.query('DELETE FROM sessions WHERE session_id = :sid', { sid })
      .then(() => done(null))
      .catch(done);
  }

  // Called on every request for an existing session. This is what makes the
  // timeout idle-based: using the app keeps you signed in, walking away for
  // half an hour does not.
  touch(sid, data, done) {
    db.query('UPDATE sessions SET expires = :expires WHERE session_id = :sid', {
      sid,
      expires: expiryOf(data),
    })
      .then(() => done(null))
      .catch(done);
  }
}

function expiryOf(data) {
  return data?.cookie?.expires ? new Date(data.cookie.expires) : new Date(Date.now() + 30 * 60 * 1000);
}

// Expired rows are ignored when read, but would pile up forever without this.
// app.js calls it hourly.
async function removeExpired() {
  await db.query('DELETE FROM sessions WHERE expires < UTC_TIMESTAMP()');
}

module.exports = { SqlServerStore, removeExpired };
