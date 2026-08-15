// Recording literature as it arrives. This is the only thing that adds stock.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const { badRequest, notFound } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/shipments', async (req, res, next) => {
  try {
    const shipments = await db.query(
      `SELECT TOP 50
         s.id, s.received_date AS receivedDate, u.full_name AS receivedBy,
         (SELECT ISNULL(SUM(quantity), 0) FROM shipment_items i WHERE i.shipment_id = s.id) AS copies
       FROM shipments s
       JOIN users u ON u.id = s.received_by
       ORDER BY s.received_date DESC, s.id DESC`
    );
    res.render('shipments/list', { title: 'Shipments', shipments });
  } catch (err) {
    next(err);
  }
});

router.get('/shipments/new', async (req, res, next) => {
  try {
    res.render('shipments/form', {
      title: 'Record a shipment',
      issues: await selectableIssues(),
      today: new Date().toISOString().slice(0, 10),
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/shipments', async (req, res, next) => {
  try {
    const receivedDate = (req.body.receivedDate ?? '').trim();
    if (!receivedDate) throw badRequest('Enter the date it arrived.');

    const items = readItems(req.body);
    if (items.length === 0) throw badRequest('Add at least one publication.');

    // The shipment and its contents are written together: a shipment recorded
    // without its items would silently overstate nothing and understate stock.
    const id = await db.transaction(async (run) => {
      const [shipment] = await run(
        `INSERT INTO shipments (received_date, notes, received_by)
         OUTPUT inserted.id
         VALUES (@receivedDate, @notes, @userId)`,
        {
          receivedDate,
          notes: (req.body.notes ?? '').trim() || null,
          userId: req.session.user.id,
        }
      );

      for (const item of items) {
        await run(
          `INSERT INTO shipment_items (shipment_id, issue_id, quantity)
           VALUES (@shipmentId, @issueId, @quantity)`,
          { shipmentId: shipment.id, ...item }
        );
      }
      return shipment.id;
    });

    res.redirect(`/shipments/${id}`);
  } catch (err) {
    if (err.status === 400 || err.number === 2601 || err.number === 2627) {
      const message =
        err.status === 400 ? err.message : 'The same publication is listed twice — combine the quantities.';
      return res.status(400).render('shipments/form', {
        title: 'Record a shipment',
        issues: await selectableIssues(),
        today: (req.body.receivedDate ?? '').trim(),
        error: message,
      });
    }
    next(err);
  }
});

router.get('/shipments/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [shipment] = await db.query(
      `SELECT s.*, u.full_name AS receivedBy
       FROM shipments s JOIN users u ON u.id = s.received_by
       WHERE s.id = @id`,
      { id }
    );
    if (!shipment) throw notFound('No such shipment.');

    const items = await db.query(
      `SELECT si.quantity, p.name AS publication, p.language, i.label AS issue
       FROM shipment_items si
       JOIN publication_issues i ON i.id = si.issue_id
       JOIN publications p ON p.id = i.publication_id
       WHERE si.shipment_id = @id
       ORDER BY p.name`,
      { id }
    );

    res.render('shipments/detail', { title: 'Shipment', shipment, items });
  } catch (err) {
    next(err);
  }
});

/** Every issue that can be received, newest first. */
function selectableIssues() {
  return db.query(
    `SELECT i.id, p.name + ' (' + p.language + ') — ' + i.label AS label
     FROM publication_issues i
     JOIN publications p ON p.id = i.publication_id
     WHERE p.is_active = 1
     ORDER BY p.name, i.sort_order DESC`
  );
}

/**
 * Pulls the line items out of the submitted form.
 *
 * The form sends matching lists of issue and quantity boxes. Blank rows are
 * skipped, so leaving spare rows empty is fine.
 */
function readItems(body) {
  const issueIds = [].concat(body.issueId ?? []);
  const quantities = [].concat(body.quantity ?? []);

  return issueIds
    .map((issueId, index) => ({ issueId: Number(issueId), quantity: Number(quantities[index]) }))
    .filter((item) => item.issueId || item.quantity)
    .map((item) => {
      if (!item.issueId) throw badRequest('Choose a publication for every row you filled in.');
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw badRequest('Every quantity must be 1 or more.');
      }
      return item;
    });
}

module.exports = router;
