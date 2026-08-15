// What is on the shelf. Counts are typed in directly here.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const { badRequest } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/stock', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT i.id, i.label AS issue, i.stock,
              p.id AS publicationId, p.name AS publication, p.language, p.font, p.kind
       FROM publication_issues i
       JOIN publications p ON p.id = i.publication_id
       WHERE p.is_active = 1
       ORDER BY p.kind, p.name, p.language, p.font, i.sort_order DESC`
    );

    // Grouped by publication so the page reads like the shelf rather than one
    // long undifferentiated list.
    const groups = [];
    for (const row of rows) {
      const last = groups[groups.length - 1];
      if (last && last.publicationId === row.publicationId) {
        last.issues.push(row);
      } else {
        groups.push({
          publicationId: row.publicationId,
          name: row.publication,
          language: row.language,
          font: row.font,
          kind: row.kind,
          issues: [row],
        });
      }
    }

    res.render('stock/list', { title: 'Stock', groups, saved: req.query.saved === '1' });
  } catch (err) {
    next(err);
  }
});

/**
 * Saves the counts typed on the stock page.
 *
 * The form sends each issue's original count alongside the new one, and only
 * rows that actually changed are written. That way, leaving the page open while
 * someone else makes up a package does not wipe out their change when this is
 * saved.
 */
router.post('/stock', async (req, res, next) => {
  try {
    const submitted = req.body.stock ?? {};
    const original = req.body.was ?? {};

    const changes = [];
    for (const [issueId, value] of Object.entries(submitted)) {
      const stock = Number(value);
      if (!Number.isInteger(stock) || stock < 0) throw badRequest('Every count must be zero or more.');
      if (stock !== Number(original[issueId])) changes.push({ issueId: Number(issueId), stock });
    }

    if (changes.length > 0) {
      await db.transaction(async (run) => {
        for (const change of changes) {
          await run('UPDATE publication_issues SET stock = @stock WHERE id = @issueId', change);
        }
      });
    }

    res.redirect('/stock?saved=1');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
