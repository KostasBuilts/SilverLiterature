// Households: who receives literature, and what they expect each month.

const express = require('express');
const db = require('./../db');
const due = require('./../due');
const { requireLogin } = require('./../auth');
const activity = require('./../activity');
const { badRequest, notFound } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

router.get('/households', async (req, res, next) => {
  try {
    const households = await db.query(
      `SELECT h.id, h.name, h.phone,
              (SELECT COUNT(*) FROM standing_orders s
               WHERE s.household_id = h.id AND s.is_active = 1) AS orders
       FROM households h
       WHERE h.is_active = 1
       ORDER BY h.name`
    );
    res.render('households/list', { title: 'Households', households });
  } catch (err) {
    next(err);
  }
});

router.get('/households/new', (req, res) => {
  res.render('households/form', { title: 'New household', household: {}, error: null });
});

router.post('/households', async (req, res, next) => {
  try {
    const fields = readForm(req.body);
    const created = await db.query(
      `INSERT INTO households (name, address, phone, notes)
       VALUES (:name, :address, :phone, :notes)`,
      fields
    );
    await activity.log(req, 'household.created', `Added household "${fields.name}"`);
    res.redirect(`/households/${created.insertId}`);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).render('households/form', {
        title: 'New household',
        household: req.body,
        error: err.message,
      });
    }
    next(err);
  }
});

router.get('/households/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [household] = await db.query('SELECT * FROM households WHERE id = :id', { id });
    if (!household) throw notFound('No such household.');

    const [publishers, orders, packages, dueNow, publications] = await Promise.all([
      db.query('SELECT id, name FROM publishers WHERE household_id = :id AND is_active = 1 ORDER BY name', { id }),
      db.query(
        `SELECT s.id, s.quantity, p.name, p.language, p.font
         FROM standing_orders s
         JOIN publications p ON p.id = s.publication_id
         WHERE s.household_id = :id AND s.is_active = 1
         ORDER BY p.name`,
        { id }
      ),
      db.query(
        `SELECT id, status, prepared_at AS preparedAt, closed_at AS closedAt
         FROM packages WHERE household_id = :id ORDER BY prepared_at DESC LIMIT 20`,
        { id }
      ),
      due.forHousehold(id),
      // Only publications this household has not already got an order for.
      db.query(
        `SELECT p.id, p.name, p.language, p.font FROM publications p
         WHERE p.is_active = 1
           AND NOT EXISTS (SELECT 1 FROM standing_orders s
                           WHERE s.publication_id = p.id AND s.household_id = :id AND s.is_active = 1)
         ORDER BY p.name`,
        { id }
      ),
    ]);

    const [open] = await db.query(
      `SELECT id FROM packages WHERE household_id = :id AND status = 'prepared' LIMIT 1`,
      { id }
    );

    res.render('households/detail', {
      title: household.name,
      household,
      publishers,
      orders,
      packages,
      due: dueNow,
      publications,
      openPackageId: open?.id ?? null,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/households/:id/edit', async (req, res, next) => {
  try {
    const [household] = await db.query('SELECT * FROM households WHERE id = :id', { id: Number(req.params.id) });
    if (!household) throw notFound('No such household.');
    res.render('households/form', { title: `Edit ${household.name}`, household, error: null });
  } catch (err) {
    next(err);
  }
});

router.post('/households/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const fields = readForm(req.body);
    await db.query(
      `UPDATE households SET name = :name, address = :address, phone = :phone, notes = :notes
       WHERE id = :id`,
      { ...fields, id }
    );
    await activity.log(req, 'household.updated', `Edited household "${fields.name}"`);
    res.redirect(`/households/${id}`);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).render('households/form', {
        title: 'Edit household',
        household: { ...req.body, id },
        error: err.message,
      });
    }
    next(err);
  }
});

// Households are switched off rather than deleted, so their delivery history
// stays intact.
router.post('/households/:id/deactivate', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [h] = await db.query('SELECT name FROM households WHERE id = :id', { id });
    await db.query('UPDATE households SET is_active = 0 WHERE id = :id', { id });
    await activity.log(req, 'household.deactivated', `Deactivated household "${h?.name ?? id}"`);
    res.redirect('/households');
  } catch (err) {
    next(err);
  }
});

// --- people in the household ---

router.post('/households/:id/publishers', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const name = (req.body.name ?? '').trim();
    if (!name) throw badRequest('Enter a name.');
    await db.query('INSERT INTO publishers (household_id, name) VALUES (:id, :name)', { id, name });
    await activity.log(req, 'publisher.added', `Added "${name}" to a household`);
    res.redirect(`/households/${id}`);
  } catch (err) {
    next(err);
  }
});

router.post('/publishers/:id/remove', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    // MySQL cannot hand back the row it just changed, so read the details first.
    const [row] = await db.query(
      'SELECT household_id AS householdId, name FROM publishers WHERE id = :id',
      { id }
    );
    await db.query('UPDATE publishers SET is_active = 0 WHERE id = :id', { id });
    await activity.log(req, 'publisher.removed', `Removed "${row?.name ?? ''}" from a household`);
    res.redirect(`/households/${row?.householdId ?? ''}`);
  } catch (err) {
    next(err);
  }
});

// --- standing orders ---

router.post('/households/:id/orders', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const publicationId = Number(req.body.publicationId);
    const quantity = Number(req.body.quantity);
    if (!publicationId) throw badRequest('Choose a publication.');
    if (!Number.isInteger(quantity) || quantity < 1) throw badRequest('Quantity must be 1 or more.');

    await db.query(
      `INSERT INTO standing_orders (household_id, publication_id, quantity)
       VALUES (:id, :publicationId, :quantity)`,
      { id, publicationId, quantity }
    );
    const [info] = await db.query(
      `SELECT h.name AS household, p.name AS publication
       FROM households h, publications p WHERE h.id = :id AND p.id = :publicationId`,
      { id, publicationId }
    );
    await activity.log(
      req, 'order.added',
      `Standing order: ${quantity} × ${info?.publication ?? ''} for "${info?.household ?? ''}"`
    );
    res.redirect(`/households/${id}`);
  } catch (err) {
    // The database refuses a second active order for the same publication.
    if (db.isDuplicate(err)) {
      return next(badRequest('That publication is already on this household’s list.'));
    }
    next(err);
  }
});

router.post('/orders/:id/remove', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [before] = await db.query(
      `SELECT s.household_id AS householdId, h.name AS household, p.name AS publication
       FROM standing_orders s
       JOIN households h ON h.id = s.household_id
       JOIN publications p ON p.id = s.publication_id
       WHERE s.id = :id`,
      { id }
    );
    await db.query('UPDATE standing_orders SET is_active = 0 WHERE id = :id', { id });
    await activity.log(
      req, 'order.removed',
      `Ended standing order for ${before?.publication ?? ''} at "${before?.household ?? ''}"`
    );
    res.redirect(`/households/${before?.householdId ?? ''}`);
  } catch (err) {
    next(err);
  }
});

function readForm(body) {
  const name = (body.name ?? '').trim();
  if (!name) throw badRequest('Enter a household name.');
  return {
    name,
    address: (body.address ?? '').trim() || null,
    phone: (body.phone ?? '').trim() || null,
    notes: (body.notes ?? '').trim() || null,
  };
}

module.exports = router;
