// What is on the shelf. Counts are typed in directly here.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const activity = require('./../activity');
const catalog = require('./../catalog');
const due = require('./../due');
const { badRequest, notFound, conflict } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/stock', async (req, res, next) => {
  try {
    const rows = await db.query(
      `SELECT i.id, i.label AS issue, i.stock,
              p.id AS publicationId, p.name AS publication, p.language, p.font, p.kind,
              p.is_periodical AS isPeriodical, i.sort_order AS sortOrder
       FROM publications p
       LEFT JOIN publication_issues i ON i.publication_id = p.id AND i.is_active = 1
       WHERE p.is_active = 1
       ORDER BY p.kind, p.name, p.language, p.font, i.sort_order DESC`
    );

    // Grouped by publication so the page reads like the shelf rather than one
    // long undifferentiated list.
    const groups = [...Map.groupBy(rows, (r) => r.publicationId).values()].map((issues) => ({
      ...issues[0],
      issues: issues.filter((i) => i.id !== null), // one empty row means no issues yet
      next: monthAfter(issues[0].sortOrder), // newest first, so this is the latest
    }));

    res.render('stock/list', { title: 'Stock', groups, months: catalog.MONTHS, saved: req.query.saved === '1' });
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

/** Shows what removing a past issue would mean, before doing it. */
router.get('/issues/:id/remove', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [issue] = await db.query(
      `SELECT i.id, i.label, i.stock, p.id AS publicationId, p.name AS publication, p.language, p.font,
              p.is_periodical AS isPeriodical
       FROM publication_issues i JOIN publications p ON p.id = i.publication_id
       WHERE i.id = @id AND i.is_active = 1`,
      { id }
    );
    if (!issue) throw notFound('No such issue, or it was already removed.');
    res.render('stock/remove', { title: 'Remove from stock', issue, expecting: await due.countExpecting(id) });
  } catch (err) {
    next(err);
  }
});

// Hidden, never deleted: past packages still name it, and adding the same month
// again brings it back. Only monthly issues; for anything else the page removes
// the publication itself, which would be left with nothing to hand out.
router.post('/issues/:id/remove', async (req, res, next) => {
  try {
    await db.transaction(async (run) => {
      const [issue] = await run(
        `UPDATE publication_issues SET is_active = 0
         WHERE id = @id AND is_active = 1
           AND publication_id IN (SELECT id FROM publications WHERE is_periodical = 1)
         RETURNING publication_id AS publicationId, label, stock`,
        { id: Number(req.params.id) }
      );
      if (!issue) throw notFound('No such issue, or it was already removed.');

      const [pub] = await run('SELECT name, language FROM publications WHERE id = @publicationId', issue);
      await activity.log(
        req, 'issue.removed',
        `Removed ${issue.label} of ${pub.name} (${pub.language}) with ${issue.stock} copies left`,
        run
      );
    });
    res.redirect('/stock?saved=1');
  } catch (err) {
    next(err);
  }
});

/** The month most likely to arrive next: the one after the latest, or this one. */
function monthAfter(sortOrder) {
  const today = new Date();
  if (!sortOrder) return { month: today.getUTCMonth() + 1, year: today.getUTCFullYear() };
  const [year, month] = [Math.floor(sortOrder / 100), sortOrder % 100];
  return month === 12 ? { month: 1, year: year + 1 } : { month: month + 1, year };
}

module.exports = router;
