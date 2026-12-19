// Taking a backup and loading one. Administrators only.

const express = require('express');
const auth = require('./../auth');
const activity = require('./../activity');
const backup = require('./../backup');
const { AppError, badRequest } = require('./../errors');

const router = express.Router();
router.use(auth.requireLogin, auth.requireAdmin);

router.get('/backup', (req, res) => {
  res.render('backup/index', { title: 'Backup' });
});

// A POST rather than a link, so it carries the form token like every other
// action, and a page on another site cannot trigger it.
router.post('/backup/download', async (req, res, next) => {
  try {
    const file = await backup.create();
    await activity.log(req, 'database.backup', 'Downloaded a backup of the data');

    res.set({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="silverliterature-backup-${file.createdAt.slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    });
    res.send(`${JSON.stringify(file, null, 1)}\n`);
  } catch (err) {
    next(err);
  }
});

// The page sends the file's text as JSON and shows the answer, so this replies
// with JSON, errors included. Pages built for people are no use to a script.
router.post('/backup/restore', express.json({ limit: '25mb' }), async (req, res, next) => {
  try {
    if (req.query.confirm !== 'replace') throw badRequest('Confirm that you want to replace the current data.');
    res.json({ ok: true, ...(await backup.restore(req.body, req)) });
  } catch (err) {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Faults from reading the upload, before the route above ever runs.
router.use('/backup/restore', (err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'That file is too large to be a backup.' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'That file is not valid JSON, so it is not a backup.' });
  }
  next(err);
});

module.exports = router;
