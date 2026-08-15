// The home screen: what needs doing today.
//
// The real list — households whose next issue is due — needs standing orders
// and delivery history, which are the next things to build. For now this shows
// the counts we can already answer, so the page is honest about what exists.

const express = require('express');
const db = require('./../db');
const auth = require('./../auth');

const router = express.Router();

router.get('/', auth.requireLogin, async (req, res, next) => {
  try {
    const [counts] = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM households WHERE is_active = 1)   AS households,
        (SELECT COUNT(*) FROM publications WHERE is_active = 1) AS publications,
        (SELECT COUNT(*) FROM packages WHERE status = 'prepared') AS waiting
    `);

    res.render('home', { title: 'Home', counts });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
