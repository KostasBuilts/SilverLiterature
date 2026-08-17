// Recording who changed what, and when.
//
// Every route that changes something calls `log`. Administrators read the
// result at /activity.
//
// Entries are written but never updated or deleted. Recording a mistake and
// then quietly editing the record of it would defeat the point.

const db = require('./db');

/**
 * Writes one entry.
 *
 * @param {object} req      the request, for who is signed in
 * @param {string} action   short dotted name, e.g. 'household.created'
 * @param {string} summary  what changed, in words someone can read later
 * @param {Function} [run]  a transaction's query function, when the change is
 *                          part of one — then the entry commits or rolls back
 *                          with the change it describes, and the two can never
 *                          disagree
 */
async function log(req, action, summary, run) {
  const user = req.session?.user;
  const runner = run ? { query: run } : db;

  await runner.query(
    `INSERT INTO activity_log (user_id, user_name, action, summary)
     VALUES (@userId, @userName, @action, @summary)`,
    {
      userId: user?.id ?? null,
      userName: user?.fullName ?? 'Unknown',
      action,
      // The column stops at 400 characters; trimming here beats an error that
      // would roll back the change this entry was meant to describe.
      summary: String(summary).slice(0, 400),
    }
  );
}

module.exports = { log };
