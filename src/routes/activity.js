// The change log. Administrators only.

const express = require('express');
const db = require('./../db');
const auth = require('./../auth');

const router = express.Router();
router.use(auth.requireLogin, auth.requireAdmin);

const PER_PAGE = 100;

router.get('/activity', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const who = (req.query.who ?? '').trim();

    // Named parameters cannot stand in for a table or column, so anything that
    // shapes the query itself has to be a fixed string chosen here — never text
    // from the address bar pasted into the SQL.
    const filter = who ? 'WHERE a.user_name = @who' : '';

    const [rows, [{ total }], people] = await Promise.all([
      db.query(
        `SELECT a.at, a.user_name AS userName, a.action, a.summary
         FROM activity_log a
         ${filter}
         ORDER BY a.at DESC, a.id DESC
         OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY`,
        { skip: (page - 1) * PER_PAGE, take: PER_PAGE, who }
      ),
      db.query(`SELECT COUNT(*) AS total FROM activity_log a ${filter}`, { who }),
      db.query('SELECT DISTINCT user_name AS name FROM activity_log ORDER BY user_name'),
    ]);

    res.render('activity/list', {
      title: 'Activity',
      rows,
      people,
      who,
      page,
      pages: Math.max(1, Math.ceil(total / PER_PAGE)),
      total,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
