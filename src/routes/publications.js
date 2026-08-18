// Publications, their monthly issues, and how many copies are on the shelf.

const express = require('express');
const db = require('./../db');
const catalog = require('./../catalog');
const { requireLogin } = require('./../auth');
const activity = require('./../activity');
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
      `SELECT p.id, p.name, p.language, p.kind, p.font, p.is_periodical AS isPeriodical,
              (SELECT COUNT(*) FROM publication_issues i WHERE i.publication_id = p.id) AS issues,
              (SELECT ISNULL(SUM(i.stock), 0) FROM publication_issues i WHERE i.publication_id = p.id) AS stock
       FROM publications p
       WHERE p.is_active = 1
       ORDER BY p.kind, p.name, p.language, p.font`
    );
    res.render('publications/list', { title: 'Publications', publications });
  } catch (err) {
    next(err);
  }
});

router.get('/publications/new', (req, res) => {
  res.render('publications/form', {
    title: 'New publication',
    publication: {},
    kinds: catalog.KINDS,
    kindsWithFont: catalog.KINDS_WITH_FONT,
    fonts: catalog.FONTS,
    error: null,
  });
});

router.post('/publications', async (req, res, next) => {
  try {
    const fields = readForm(req.body);

    const id = await db.transaction(async (run) => {
      const [row] = await run(
        `INSERT INTO publications (name, language, kind, font, is_periodical)
         OUTPUT inserted.id
         VALUES (@name, @language, @kind, @font, @isPeriodical)`,
        fields
      );

      // Anything that is not monthly still needs one issue to exist, so that
      // packages and stock always have something to point at. A single
      // 'Standard' issue means no query anywhere needs a special case for books.
      if (!fields.isPeriodical) {
        await run(
          `INSERT INTO publication_issues (publication_id, label, sort_order) VALUES (@id, 'Standard', 0)`,
          { id: row.id }
        );
      }
      return row.id;
    });

    await activity.log(
      req, 'publication.created',
      `Added ${fields.kind}: ${fields.name} (${fields.language}${fields.font === 'large' ? ', large print' : ''})`
    );
    res.redirect(`/publications/${id}`);
  } catch (err) {
    if (err.status === 400 || isDuplicate(err)) {
      return res.status(400).render('publications/form', {
        title: 'New publication',
        publication: req.body,
        kinds: catalog.KINDS,
        kindsWithFont: catalog.KINDS_WITH_FONT,
        fonts: catalog.FONTS,
        error: err.status === 400 ? err.message : 'That publication already exists.',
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
      `SELECT id, label, stock FROM publication_issues
       WHERE publication_id = @id ORDER BY sort_order DESC`,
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

// Adds one month of a monthly publication, and optionally the copies that came
// with it — so a new arrival is one step rather than two.
//
// The label and the ordering are worked out from the month and year chosen, so
// the sequence that decides what comes next is never typed by hand.
router.post('/publications/:id/issues', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const month = Number(req.body.month);
    const year = Number(req.body.year);
    const stock = req.body.stock === '' ? 0 : Number(req.body.stock);

    if (!(month >= 1 && month <= 12)) throw badRequest('Choose a month.');
    if (!(year >= 2000 && year <= 2100)) throw badRequest('Choose a year.');
    if (!Number.isInteger(stock) || stock < 0) throw badRequest('Copies must be zero or more.');

    await db.query(
      `INSERT INTO publication_issues (publication_id, label, sort_order, stock)
       VALUES (@id, @label, @sortOrder, @stock)`,
      {
        id,
        label: `${MONTHS[month - 1]} ${year}`,
        // 202608 for August 2026, so ordering by this number is chronological.
        sortOrder: year * 100 + month,
        stock,
      }
    );
    const [pub] = await db.query('SELECT name, language FROM publications WHERE id = @id', { id });
    await activity.log(
      req, 'issue.added',
      `Added ${MONTHS[month - 1]} ${year} of ${pub?.name ?? ''} (${pub?.language ?? ''}) with ${stock} copies`
    );
    res.redirect(`/publications/${id}`);
  } catch (err) {
    if (isDuplicate(err)) return next(badRequest('That month has already been added.'));
    next(err);
  }
});

/**
 * Removes a publication.
 *
 * If it has never been handed out, it is deleted outright — a publication added
 * by mistake should not linger. Once it appears in a household's history it is
 * only switched off instead, so that history keeps making sense.
 */
router.post('/publications/:id/remove', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const [pub] = await db.query('SELECT name, language FROM publications WHERE id = @id', { id });
    const [used] = await db.query(
      `SELECT TOP 1 1 AS inUse
       FROM package_items pi
       JOIN publication_issues i ON i.id = pi.issue_id
       WHERE i.publication_id = @id`,
      { id }
    );

    if (used) {
      await db.transaction(async (run) => {
        await run('UPDATE publications SET is_active = 0 WHERE id = @id', { id });
        // Stop it appearing in future packages too.
        await run('UPDATE standing_orders SET is_active = 0 WHERE publication_id = @id', { id });
      });
    } else {
      await db.transaction(async (run) => {
        await run('DELETE FROM standing_orders WHERE publication_id = @id', { id });
        // publication_issues goes with it, through ON DELETE CASCADE.
        await run('DELETE FROM publications WHERE id = @id', { id });
      });
    }

    await activity.log(
      req, 'publication.removed',
      `${used ? 'Hid' : 'Deleted'} ${pub?.name ?? ''} (${pub?.language ?? ''})`
    );
    res.redirect('/publications');
  } catch (err) {
    next(err);
  }
});

function readForm(body) {
  const name = (body.name ?? '').trim();
  const language = (body.language ?? '').trim();
  const kind = (body.kind ?? '').trim();

  if (!name) throw badRequest('Enter a name.');
  if (!language) throw badRequest('Enter a language.');
  if (!catalog.KINDS.includes(kind)) throw badRequest('Choose a kind.');

  // Only the kinds that genuinely come both ways carry a font; storing one on
  // the others would put a meaningless distinction into the unique constraint
  // and allow near-duplicate rows.
  let font = null;
  if (catalog.hasFont(kind)) {
    font = (body.font ?? '').trim();
    if (!['regular', 'large'].includes(font)) throw badRequest('Choose regular or large print.');
  }

  return { name, language, kind, font, isPeriodical: catalog.isMonthly(kind) ? 1 : 0 };
}

/** SQL Server's two "that value is already taken" errors. */
const isDuplicate = (err) => err.number === 2601 || err.number === 2627;

module.exports = router;
