// Session store backed by the `sessions` table in SQL Server.
//
// Why hand-written rather than a library: the documented design already
// specifies a `sessions` table with a particular shape (docs/03_Database_Design.md),
// including a `user_id` column we added so an admin can invalidate every
// session belonging to one account. The available SQL Server session-store
// packages expect their own table layout, so using one would mean bending the
// schema to fit the library. The Store interface is four methods, so we
// implement it directly instead.
//
// Sessions live server-side: the browser only ever holds an opaque ID, so a
// user cannot tamper with their own session contents.

const session = require('express-session');
const db = require('./pool');
const logger = require('./../logger');

class SqlServerSessionStore extends session.Store {
  /** Loads a session by ID, treating expired rows as absent. */
  get(sid, callback) {
    db.query('SELECT data, expires FROM sessions WHERE session_id = @sid;', { sid })
      .then((rows) => {
        if (rows.length === 0) return callback(null, null);

        const row = rows[0];
        if (row.expires && new Date(row.expires) < new Date()) {
          // Expired. Clean it up and report "no session" so the user is
          // treated as signed out.
          return this.destroy(sid, () => callback(null, null));
        }

        callback(null, row.data ? JSON.parse(row.data) : null);
      })
      .catch((err) => callback(err));
  }

  /** Creates or updates a session row. */
  set(sid, sessionData, callback) {
    const expires = this.#expiryOf(sessionData);
    const data = JSON.stringify(sessionData);
    // Populated on login so "sign out every session for this user" is possible.
    const userId = sessionData?.user?.id ?? null;

    // MERGE with HOLDLOCK is the standard SQL Server upsert: it prevents two
    // concurrent requests for the same session from both deciding to INSERT.
    db.query(
      `MERGE sessions WITH (HOLDLOCK) AS target
       USING (SELECT @sid AS session_id) AS source
         ON target.session_id = source.session_id
       WHEN MATCHED THEN
         UPDATE SET expires = @expires, data = @data, user_id = @userId
       WHEN NOT MATCHED THEN
         INSERT (session_id, expires, data, user_id)
         VALUES (@sid, @expires, @data, @userId);`,
      { sid, expires, data, userId }
    )
      .then(() => callback(null))
      .catch((err) => callback(err));
  }

  /** Removes a session (sign-out, or expiry cleanup). */
  destroy(sid, callback) {
    db.query('DELETE FROM sessions WHERE session_id = @sid;', { sid })
      .then(() => callback(null))
      .catch((err) => callback(err));
  }

  /**
   * Extends a session's expiry without rewriting its data.
   *
   * express-session calls this on each request for an already-loaded session,
   * which is what makes the idle timeout "sliding" — activity keeps you signed
   * in, inactivity signs you out.
   */
  touch(sid, sessionData, callback) {
    db.query('UPDATE sessions SET expires = @expires WHERE session_id = @sid;', {
      sid,
      expires: this.#expiryOf(sessionData),
    })
      .then(() => callback(null))
      .catch((err) => callback(err));
  }

  #expiryOf(sessionData) {
    const cookieExpiry = sessionData?.cookie?.expires;
    return cookieExpiry ? new Date(cookieExpiry) : new Date(Date.now() + 30 * 60 * 1000);
  }

  /**
   * Deletes rows that have already expired.
   *
   * Expired sessions are ignored on read, but without this they would
   * accumulate in the table forever. Called on an interval from app startup.
   */
  static async pruneExpired() {
    try {
      await db.query('DELETE FROM sessions WHERE expires < SYSUTCDATETIME();');
    } catch (err) {
      logger.error('Failed to prune expired sessions', err);
    }
  }
}

module.exports = SqlServerSessionStore;
