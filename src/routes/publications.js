// Publications and their issues.

const express = require('express');
const db = require('./../db');
const { requireLogin } = require('./../auth');
const { badRequest, notFound } = require('./../errors');

const router = express.Router();
router.use(requireLogin);

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

router.get('/publications', async (req, res, next) => {
  try {
    const publications = await db.query(
      `SELECT p.id, p.name, p.language, p.kind, p.is_periodical AS isPeriodical,
              (SELECT COUNT(*) FROM publication_issues i WHERE i.publication_id = p.id) AS issues
       FROM publications p
       WHERE p.is_active = 1
       ORDER BY p.name, p.language`
    );
    res.render('publications/list', { title: 'Publications', publications });
  } catch (err) {
    next(err);
  }
});

router.get('/publications/new', (req, res) => {
  res.render('publications/form', { title: 'New publication', publication: {}, error: null });
});

router.post('/publications', async (req, res, next) => {
  try {
    const name = (req.body.name ?? '').trim();
    const language = (req.body.language ?? '').trim();
    const kind = (req.body.kind ?? '').trim();
    // A monthly title gets issues added month by month. Anything else is a
    // single fixed item.
    const isPeriodical = req.body.isPeriodical === 'on';

    if (!name) throw badRequest('Enter a name.');
    if (!language) throw badRequest('Enter a language.');
    if (!kind) throw badRequest('Enter a kind, such as Watchtower or Brochure.');

    const id = await db.transaction(async (run) => {
      const [row] = await run(
        `INSERT INTO publications (name, language, kind, is_periodical)
         OUTPUT inserted.id
         VALUES (@name, @language, @kind, @isPeriodical)`,
        { name, language, kind, isPeriodical: isPeriodical ? 1 : 0 }
      );

      // Something that is not issued monthly still needs one issue to exist, so
      // that shipments, packages and stock always have something to point at.
      // Giving it a single 'Standard' issue means no query anywhere needs a
      // special case for books and brochures.
      if (!isPeriodical) {
        await run(
          `INSERT INTO publication_issues (publication_id, label, sort_order)
           VALUES (@id, 'Standard', 0)`,
          { id: row.id }
        );
      }
      return row.id;
    });

    res.redirect(`/publications/${id}`);
  } catch (err) {
    if (err.status === 400 || err.number === 2601 || err.number === 2627) {
      const message = err.status === 400 ? err.message : 'That name and language already exist.';
      return res.status(400).render('publications/form', {
        title: 'New publication',
        publication: req.body,
        error: message,
      });
    }
    next(err);
  }
});

router.get('/publications/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    const [publication] = await db.query('SELECT * FROM publications WHERE id = @id', { id });
    if (!publication) throw notFound('No such publication.');

    const issues = await db.query(
      `SELECT i.id, i.label, ISNULL(st.on_hand, 0) AS onHand
       FROM publication_issues i
       LEFT JOIN issue_stock st ON st.issue_id = i.id
       WHERE i.publication_id = @id
       ORDER BY i.sort_order DESC`,
      { id }
    );

    const year = new Date().getUTCFullYear();
    res.render('publications/detail', {
      title: publication.name,
      publication,
      issues,
      months: MONTHS,
      years: [year - 1, year, year + 1],
      thisMonth: new Date().getUTCMonth() + 1,
      thisYear: year,
    });
  } catch (err) {
    next(err);
  }
});

// Adds one month of a periodical.
//
// The label and ordering are worked out from the month and year picked, so the
// sequence that decides what comes next is never typed by hand.
router.post('/publications/:id/issues', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const month = Number(req.body.month);
    const year = Number(req.body.year);
    if (!(month >= 1 && month <= 12)) throw badRequest('Choose a month.');
    if (!(year >= 2000 && year <= 2100)) throw badRequest('Choose a year.');

    await db.query(
      `INSERT INTO publication_issues (publication_id, label, sort_order)
       VALUES (@id, @label, @sortOrder)`,
      {
        id,
        label: `${MONTHS[month - 1]} ${year}`,
        // 202608 for August 2026, so ordering by this number is chronological.
        sortOrder: year * 100 + month,
      }
    );
    res.redirect(`/publications/${id}`);
  } catch (err) {
    if (err.number === 2601 || err.number === 2627) {
      return next(badRequest('That issue has already been added.'));
    }
    next(err);
  }
});

module.exports = router;
