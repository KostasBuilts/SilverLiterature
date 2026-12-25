// Making up a package for a household, and recording what happened to it.
//
// This is the screen the application exists for. The assistant should not have
// to remember or work anything out: the list is already correct when it loads,
// and the job is to check it and confirm.

const express = require('express');
const db = require('./../db');
const due = require('./../due');
const { requireLogin } = require('./../auth');
const activity = require('./../activity');
const { badRequest, notFound, conflict } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/households/:id/prepare', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [household] = await db.query('SELECT id, name FROM households WHERE id = @id', { id });
    if (!household) throw notFound('No such household.');

    // One package at a time per household, otherwise two half-made packages
    // could both claim the same issue.
    const [open] = await db.query(
      `SELECT id FROM packages WHERE household_id = @id AND status = 'prepared' LIMIT 1`,
      { id }
    );
    if (open) return res.redirect(`/packages/${open.id}`);

    const items = await due.forHousehold(id);
    res.render('packages/prepare', {
      title: `Prepare for ${household.name}`,
      household,
      items,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/households/:id/prepare', async (req, res, next) => {
  const householdId = Number(req.params.id);
  try {
    const chosen = readChosen(req.body);
    if (chosen.length === 0) throw badRequest('Tick at least one item to include.');

    const packageId = await db.transaction(async (run) => {
      const [open] = await run(
        `SELECT id FROM packages WHERE household_id = @householdId AND status = 'prepared' LIMIT 1`,
        { householdId }
      );
      if (open) throw conflict('A package for this household is already waiting.');

      const [pkg] = await run(
        `INSERT INTO packages (household_id, prepared_by) VALUES (@householdId, @userId)
         RETURNING id`,
        { householdId, userId: req.session.user.id }
      );

      // Worked out again here rather than trusted from the form. The screen may
      // have been open a while, and what is due may have changed since.
      const dueNow = new Set((await due.forHousehold(householdId, run)).map((d) => d.issueId));

      for (const item of chosen) {
        if (!dueNow.has(item.issueId)) {
          throw conflict('One of these issues is no longer what this household gets next. Reload and try again.');
        }

        // Taking the copies off the shelf and confirming there were enough
        // happen in the same statement: the WHERE clause refuses to run if the
        // count would go negative. Checking first and subtracting after would
        // leave a gap in which another assistant could take the last copies.
        const taken = await run(
          `UPDATE publication_issues SET stock = stock - @quantity
           WHERE id = @issueId AND stock >= @quantity
           RETURNING id`,
          item
        );
        if (taken.length === 0) {
          throw conflict('There are not enough copies left of one of these issues. Reload and try again.');
        }

        await run(
          `INSERT INTO package_items (package_id, issue_id, quantity)
           VALUES (@packageId, @issueId, @quantity)`,
          { packageId: pkg.id, ...item }
        );
      }

      const [h] = await run('SELECT name FROM households WHERE id = @householdId', { householdId });
      await activity.log(
        req, 'package.prepared',
        `Made up a package of ${chosen.length} item${chosen.length === 1 ? '' : 's'} for "${h?.name ?? ''}"`,
        run
      );

      return pkg.id;
    });

    res.redirect(`/?done=${packageId}`); // straight on to the next household
  } catch (err) {
    next(err);
  }
});

router.get('/packages/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [pkg] = await db.query(
      `SELECT p.*, h.name AS householdName, u.full_name AS preparedBy
       FROM packages p
       JOIN households h ON h.id = p.household_id
       JOIN users u ON u.id = p.prepared_by
       WHERE p.id = @id`,
      { id }
    );
    if (!pkg) throw notFound('No such package.');

    const items = await db.query(
      `SELECT pi.quantity, pub.name AS publication, pub.language, pub.font, i.label AS issue
       FROM package_items pi
       JOIN publication_issues i ON i.id = pi.issue_id
       JOIN publications pub ON pub.id = i.publication_id
       WHERE pi.package_id = @id
       ORDER BY pub.name`,
      { id }
    );

    res.render('packages/detail', { title: 'Package', pkg, items });
  } catch (err) {
    next(err);
  }
});

// Closing a package off. Only one of these applies, and only while it is still
// waiting, or after a failed attempt: a bag nobody took can still be delivered
// later, or brought back and cancelled.
router.post('/packages/:id/delivered', (req, res, next) => close(req, res, next, 'delivered'));
router.post('/packages/:id/failed', (req, res, next) => close(req, res, next, 'failed'));
router.post('/packages/:id/cancelled', (req, res, next) => close(req, res, next, 'cancelled'));

// Undoes a mistaken tap on Delivered.
router.post('/packages/:id/reopen', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    await db.transaction(async (run) => {
      const [pkg] = await run(
        `UPDATE packages SET status = 'prepared', closed_at = NULL
         WHERE id = @id AND status = 'delivered'
         RETURNING household_id AS householdId`,
        { id }
      );
      if (!pkg) throw conflict('This package is not marked as delivered.');

      const [h] = await run('SELECT name FROM households WHERE id = @householdId', pkg);
      await activity.log(req, 'package.reopened', `Not delivered after all: "${h.name}"`, run);
    });
    res.redirect(`/deliver?done=${id}`);
  } catch (err) {
    next(err);
  }
});

async function close(req, res, next, status) {
  const id = Number(req.params.id);
  try {
    const reason = status === 'failed' ? (req.body.reason ?? '').trim() : null;
    if (status === 'failed' && !reason) throw badRequest('Say why it could not be delivered.');

    await db.transaction(async (run) => {
      const changed = await run(
        `UPDATE packages SET status = @status, closed_at = @now, failure_reason = @reason
         WHERE id = @id AND status IN ('prepared', 'failed') AND status <> @status
         RETURNING id`,
        { id, status, reason, now: new Date() }
      );

      // Nothing changed means it was already closed, quite possibly in another
      // tab. Stopping here also prevents cancelling twice and returning the same
      // copies to stock twice over.
      if (changed.length === 0) throw conflict('This package has already been closed.');

      // Cancelling puts the literature back on the shelf. Delivered and failed
      // do not: in both cases it has genuinely left, and a failed delivery is
      // still sitting in the bag waiting for another attempt.
      if (status === 'cancelled') {
        await run(
          `UPDATE publication_issues SET stock = stock + pi.quantity
           FROM package_items pi
           WHERE pi.issue_id = publication_issues.id AND pi.package_id = @id`,
          { id }
        );
      }

      const [h] = await run(
        `SELECT h.name FROM packages p JOIN households h ON h.id = p.household_id WHERE p.id = @id`,
        { id }
      );
      const wording = { delivered: 'Delivered to', failed: 'Could not deliver to', cancelled: 'Cancelled the package for' };
      await activity.log(
        req, `package.${status}`,
        `${wording[status]} "${h?.name ?? ''}"${reason ? ` — ${reason}` : ''}`,
        run
      );
    });

    res.redirect(`${status === 'cancelled' ? '/' : '/deliver'}?done=${id}`);
  } catch (err) {
    next(err);
  }
}

/**
 * Reads the ticked rows and their quantities off the prepare form.
 *
 * Each row sends its quantity under a flat name, `qty-<issue id>`, so the value
 * is looked up by the id it belongs to and nothing depends on field ordering.
 */
function readChosen(body) {
  const ticked = [].concat(body.include ?? []).map(Number);

  return ticked.map((issueId) => {
    const quantity = Number(body[`qty-${issueId}`]);
    if (!Number.isInteger(quantity) || quantity < 1) throw badRequest('Every quantity must be 1 or more.');
    return { issueId, quantity };
  });
}

module.exports = router;
