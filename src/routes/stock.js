// What is on the shelf, and corrections to it.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const { badRequest } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/stock', async (req, res, next) => {
  try {
    // issue_stock does the arithmetic; nothing here keeps its own running total.
    const rows = await db.query(
      `SELECT i.id, p.name AS publication, p.language, i.label AS issue,
              ISNULL(st.on_hand, 0) AS onHand
       FROM publication_issues i
       JOIN publications p ON p.id = i.publication_id
       LEFT JOIN issue_stock st ON st.issue_id = i.id
       WHERE p.is_active = 1
       ORDER BY p.name, i.sort_order DESC`
    );

    res.render('stock/list', { title: 'Stock', rows });
  } catch (err) {
    next(err);
  }
});

// Corrections: water damage, a recount, copies handed back. Recorded as their
// own entries rather than by editing a total, so the reason stays on record.
router.post('/stock/adjust', async (req, res, next) => {
  try {
    const issueId = Number(req.body.issueId);
    const quantity = Number(req.body.quantity);
    const reason = (req.body.reason ?? '').trim();

    if (!issueId) throw badRequest('Choose an issue.');
    if (!Number.isInteger(quantity) || quantity === 0) {
      throw badRequest('Enter how many copies: a negative number to remove, a positive one to add.');
    }
    if (!reason) throw badRequest('Say why.');

    await db.query(
      `INSERT INTO stock_adjustments (issue_id, quantity, reason, created_by)
       VALUES (@issueId, @quantity, @reason, @userId)`,
      { issueId, quantity, reason, userId: req.session.user.id }
    );

    res.redirect('/stock');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
