// What is on the shelf. Counts are typed in directly here.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const activity = require('./../activity');
const { badRequest, conflict } = require('./../errors');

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
    // Fields arrive as stock-<issue id> and was-<issue id>, so each value is
    // tied to the issue it belongs to by name.
    const changes = [];
    for (const [field, value] of Object.entries(req.body)) {
      if (!field.startsWith('stock-')) continue;

      const issueId = Number(field.slice('stock-'.length));
      // Number('') is 0, so an emptied box would quietly become a count of zero.
      const stock = String(value).trim() === '' ? NaN : Number(value);
      if (!Number.isInteger(stock) || stock < 0) throw badRequest('Every count must be zero or more.');

      const was = Number(req.body[`was-${issueId}`]);
      if (!Number.isInteger(was)) throw badRequest('This page has expired. Reload it and try again.');
      if (stock !== was) changes.push({ issueId, stock, was });
    }

    if (changes.length > 0) {
      // Each count is logged with what it was before, so a wrong entry can be
      // traced back rather than merely noticed.
      const labels = await db.query(
        `SELECT i.id, p.name || ' (' || p.language || ') ' || i.label AS label
         FROM publication_issues i JOIN publications p ON p.id = i.publication_id`
      );
      const nameOf = new Map(labels.map((r) => [r.id, r.label]));

      await db.transaction(async (run) => {
        for (const change of changes) {
          // Only if the count is still what the page showed. Otherwise someone,
          // perhaps a package being made up, changed it since, and writing ours
          // would silently undo that.
          const saved = await run(
            'UPDATE publication_issues SET stock = @stock WHERE id = @issueId AND stock = @was RETURNING id',
            change
          );
          if (saved.length === 0) {
            throw conflict('A count was changed by someone else while you were editing. Reload the page and try again. Nothing was saved.');
          }
          await activity.log(
            req, 'stock.changed',
            `${nameOf.get(change.issueId) ?? 'Issue ' + change.issueId}: ${change.was} → ${change.stock}`,
            run
          );
        }
      });
    }

    res.redirect('/stock?saved=1');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
