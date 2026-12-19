// The home screen: who needs a package today.

const express = require('express');
const db = require('./../db');
const due = require('./../due');
const { requireLogin } = require('./../auth');

const router = express.Router();

router.get('/', requireLogin, async (req, res, next) => {
  try {
    const [needing, waiting, low] = await Promise.all([
      due.householdsNeedingPackages(),

      db.query(
        // A failed delivery stays here: the bag is still out, and listing it is
        // the only reminder to try again or bring it back.
        `SELECT p.id, p.status, h.name, p.prepared_at AS preparedAt
         FROM packages p
         JOIN households h ON h.id = p.household_id
         WHERE p.status IN ('prepared', 'failed')
         ORDER BY p.prepared_at`
      ),

      // Issues down to their last couple of copies. Issues never stocked at all
      // are left out: they are not running low, they simply have not arrived.
      db.query(
        `SELECT pub.name AS publication, pub.language, pub.font, i.label AS issue, i.stock
         FROM publication_issues i
         JOIN publications pub ON pub.id = i.publication_id
         WHERE pub.is_active = 1
           AND i.stock BETWEEN 1 AND 2
         ORDER BY i.stock, pub.name
         LIMIT 10`
      ),
    ]);

    res.render('home', { title: 'Home', needing, waiting, low });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
