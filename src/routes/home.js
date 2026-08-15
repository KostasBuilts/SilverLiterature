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
        `SELECT p.id, h.name, p.prepared_at AS preparedAt
         FROM packages p
         JOIN households h ON h.id = p.household_id
         WHERE p.status = 'prepared'
         ORDER BY p.prepared_at`
      ),

      // Issues that have arrived at some point but are nearly gone.
      db.query(
        `SELECT TOP 10 pub.name AS publication, pub.language, i.label AS issue, st.on_hand AS onHand
         FROM publication_issues i
         JOIN publications pub ON pub.id = i.publication_id
         JOIN issue_stock st ON st.issue_id = i.id
         WHERE st.on_hand <= 2
           AND EXISTS (SELECT 1 FROM shipment_items si WHERE si.issue_id = i.id)
         ORDER BY st.on_hand, pub.name`
      ),
    ]);

    res.render('home', { title: 'Home', needing, waiting, low });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
