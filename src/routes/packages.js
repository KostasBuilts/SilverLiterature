// Making up a package for a household, and recording what happened to it.
//
// This is the screen the application exists for. The assistant should not have
// to remember or work out anything: the list is already correct when it loads,
// and the job is to check it and confirm.

const express = require('express');
const db = require('./../db');
const due = require('./../due');
const { requireLogin } = require('./../auth');
const { badRequest, notFound, conflict } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/households/:id/prepare', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [household] = await db.query('SELECT id, name FROM households WHERE id = @id', { id });
    if (!household) throw notFound('No such household.');

    // One package at a time per household. Otherwise two half-made packages
    // could both claim the same issue.
    const [open] = await db.query(
      `SELECT TOP 1 id FROM packages WHERE household_id = @id AND status = 'prepared'`,
      { id }
    );
    if (open) return res.redirect(`/packages/${open.id}`);

    const items = await due.forHousehold(id);
    res.render('packages/prepare', { title: `Prepare for ${household.name}`, household, items });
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
        `SELECT TOP 1 id FROM packages WHERE household_id = @householdId AND status = 'prepared'`,
        { householdId }
      );
      if (open) throw conflict('A package for this household is already waiting.');

      const [pkg] = await run(
        `INSERT INTO packages (household_id, prepared_by)
         OUTPUT inserted.id
         VALUES (@householdId, @userId)`,
        { householdId, userId: req.session.user.id }
      );

      for (const item of chosen) {
        // Check again here rather than trusting the form. The screen may have
        // been open for a while, and someone else may have given out this issue
        // or taken the last copies in the meantime.
        if (!(await stillDueIn(run, householdId, item.issueId))) {
          throw conflict('Someone has already given out one of these issues. Reload and try again.');
        }

        const [stock] = await run('SELECT on_hand AS onHand FROM issue_stock WHERE issue_id = @issueId', {
          issueId: item.issueId,
        });
        if ((stock?.onHand ?? 0) < item.quantity) {
          throw conflict('There are not enough copies left of one of these issues. Reload and try again.');
        }

        await run(
          `INSERT INTO package_items (package_id, issue_id, quantity)
           VALUES (@packageId, @issueId, @quantity)`,
          { packageId: pkg.id, ...item }
        );
      }

      return pkg.id;
    });

    res.redirect(`/packages/${packageId}`);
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
      `SELECT pi.quantity, pub.name AS publication, pub.language, i.label AS issue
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

// Closing a package off. Only one of these can apply, and only while it is
// still waiting.
router.post('/packages/:id/delivered', (req, res, next) => close(req, res, next, 'delivered'));
router.post('/packages/:id/failed', (req, res, next) => close(req, res, next, 'failed'));

// Cancelling puts the literature back: the stock view stops counting a
// cancelled package, so its copies return to the shelf automatically.
router.post('/packages/:id/cancelled', (req, res, next) => close(req, res, next, 'cancelled'));

async function close(req, res, next, status) {
  const id = Number(req.params.id);
  try {
    const reason = status === 'failed' ? (req.body.reason ?? '').trim() : null;
    if (status === 'failed' && !reason) throw badRequest('Say why it could not be delivered.');

    const changed = await db.query(
      `UPDATE packages
       SET status = @status, closed_at = SYSUTCDATETIME(), failure_reason = @reason
       OUTPUT inserted.id
       WHERE id = @id AND status = 'prepared'`,
      { id, status, reason }
    );

    // No rows changed means it was already closed — possibly in another tab.
    if (changed.length === 0) throw conflict('This package has already been closed.');

    res.redirect(`/packages/${id}`);
  } catch (err) {
    next(err);
  }
}

/** Same rule as due.stillDue, run on the transaction's own connection. */
async function stillDueIn(run, householdId, issueId) {
  const rows = await run(
    `SELECT 1 AS ok FROM publication_issues i
     WHERE i.id = @issueId
       AND NOT EXISTS (
         SELECT 1 FROM package_items pi
         JOIN packages pk ON pk.id = pi.package_id
         WHERE pi.issue_id = i.id AND pk.household_id = @householdId AND pk.status <> 'cancelled'
       )`,
    { householdId, issueId }
  );
  return rows.length > 0;
}

/** Reads the ticked rows and their quantities off the prepare form. */
function readChosen(body) {
  const ticked = [].concat(body.include ?? []).map(Number);
  const quantities = body.quantity ?? {};

  return ticked.map((issueId) => {
    const quantity = Number(quantities[issueId]);
    if (!Number.isInteger(quantity) || quantity < 1) throw badRequest('Every quantity must be 1 or more.');
    return { issueId, quantity };
  });
}

module.exports = router;
