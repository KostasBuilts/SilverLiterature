// The two daily jobs: packing the bags, and handing them over.

const express = require('express');
const db = require('./../db');
const due = require('./../due');
const { requireLogin } = require('./../auth');

const router = express.Router();

router.get('/', requireLogin, async (req, res, next) => {
  try {
    const [rows, [{ bags }], done] = await Promise.all([
      due.forEveryone(),
      db.query(`SELECT COUNT(*) AS bags FROM packages WHERE status IN ('prepared', 'failed')`),
      justDone(req),
    ]);

    const households = [...Map.groupBy(rows, (r) => r.householdId).values()].map((items) => ({
      id: items[0].householdId,
      name: items[0].household,
      ready: items.filter((i) => i.stock >= i.quantity),
      short: items.filter((i) => i.stock < i.quantity),
    }));

    // Everything the bags below need, added up, so one trip to the shelf does it.
    const shelf = [...Map.groupBy(rows, (r) => r.issueId).values()]
      .map((items) => ({ ...items[0], needed: items.reduce((sum, i) => sum + i.quantity, 0) }))
      .sort((a, b) => a.publication.localeCompare(b.publication) || a.issueId - b.issueId);

    res.render('home', {
      title: 'Pack',
      toPack: households.filter((h) => h.ready.length > 0),
      stuck: households.filter((h) => h.ready.length === 0),
      shelf,
      bags,
      done,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/deliver', requireLogin, async (req, res, next) => {
  try {
    const [rows, done] = await Promise.all([
      // A failed delivery stays here: the bag is still out, and listing it is
      // the only reminder to try again or bring it back.
      db.query(
        `SELECT p.id, p.status, p.failure_reason AS reason, h.name AS household, h.address, h.phone,
                pi.quantity, pub.name AS publication, pub.language, pub.font, i.label AS issueLabel
         FROM packages p
         JOIN households h ON h.id = p.household_id
         JOIN package_items pi ON pi.package_id = p.id
         JOIN publication_issues i ON i.id = pi.issue_id
         JOIN publications pub ON pub.id = i.publication_id
         WHERE p.status IN ('prepared', 'failed')
         ORDER BY h.name, p.id, pub.name, pub.language, pub.font`
      ),
      justDone(req),
    ]);

    const bags = [...Map.groupBy(rows, (r) => r.id).values()].map((items) => ({ ...items[0], items }));
    res.render('deliver', { title: 'Deliver', bags, done });
  } catch (err) {
    next(err);
  }
});

/** The package just acted on, so the page can say so and offer to undo it. */
async function justDone(req) {
  const [pkg] = await db.query(
    `SELECT p.id, p.status, h.name AS household
     FROM packages p JOIN households h ON h.id = p.household_id WHERE p.id = @id`,
    { id: Number(req.query.done) }
  );
  return pkg ?? null;
}

module.exports = router;
