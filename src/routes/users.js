// Managing who can sign in. Administrators only.

const express = require('express');
const db = require('./../db');
const auth = require('./../auth');
const activity = require('./../activity');
const { badRequest, notFound, conflict } = require('./../errors');

const router = express.Router();
router.use(auth.requireLogin, auth.requireAdmin);

const MIN_PASSWORD = 12;

router.get('/users', async (req, res, next) => {
  try {
    const users = await db.query(
      `SELECT id, username, full_name AS fullName, role, is_active AS isActive,
              last_login_at AS lastLoginAt, locked_until AS lockedUntil
       FROM users ORDER BY is_active DESC, full_name`
    );
    res.render('users/list', { title: 'Users', users, error: null, notice: req.query.done ?? null });
  } catch (err) {
    next(err);
  }
});

router.get('/users/new', (req, res) => {
  res.render('users/form', { title: 'New user', values: {}, error: null, minPassword: MIN_PASSWORD });
});

router.post('/users', async (req, res, next) => {
  try {
    const username = (req.body.username ?? '').trim();
    const fullName = (req.body.fullName ?? '').trim();
    const role = req.body.role;
    const password = req.body.password ?? '';

    if (!username) throw badRequest('Enter a username.');
    if (!fullName) throw badRequest('Enter a full name.');
    if (!['admin', 'assistant'].includes(role)) throw badRequest('Choose a role.');
    if (password.length < MIN_PASSWORD) throw badRequest(`Password must be at least ${MIN_PASSWORD} characters.`);
    if (password !== req.body.confirm) throw badRequest('The passwords do not match.');

    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role)
       VALUES (@username, @hash, @fullName, @role)`,
      { username, hash: await auth.hashPassword(password), fullName, role }
    );
    await activity.log(req, 'user.created', `Created ${role} account "${username}" for ${fullName}`);

    res.redirect('/users?done=created');
  } catch (err) {
    if (err.status === 400 || db.isDuplicate(err)) {
      return res.status(400).render('users/form', {
        title: 'New user',
        values: req.body,
        error: err.status === 400 ? err.message : 'That username is already taken.',
        minPassword: MIN_PASSWORD,
      });
    }
    next(err);
  }
});

router.post('/users/:id/role', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const role = req.body.role;
    if (!['admin', 'assistant'].includes(role)) throw badRequest('Choose a role.');

    // Stepping yourself down to assistant would take away the very page you are
    // standing on, and could leave nobody able to manage users at all.
    if (id === req.session.user.id && role !== 'admin') {
      throw conflict('You cannot remove your own administrator access. Ask another administrator.');
    }

    const [target] = await db.query('SELECT username FROM users WHERE id = @id', { id });
    await db.query('UPDATE users SET role = @role WHERE id = @id', { id, role });
    await activity.log(req, 'user.role_changed', `Made "${target?.username ?? id}" a ${role}`);
    res.redirect('/users?done=updated');
  } catch (err) {
    next(err);
  }
});

router.post('/users/:id/active', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const active = req.body.active === '1';

    if (id === req.session.user.id && !active) {
      throw conflict('You cannot turn off your own account.');
    }

    await db.transaction(async (run) => {
      await run('UPDATE users SET is_active = @active WHERE id = @id', { id, active: active ? 1 : 0 });
      // Someone switched off should stop being signed in straight away, not
      // whenever their session happens to expire.
      if (!active) await run('DELETE FROM sessions WHERE user_id = @id', { id });

      const [target] = await run('SELECT username FROM users WHERE id = @id', { id });
      await activity.log(
        req, active ? 'user.enabled' : 'user.disabled',
        `${active ? 'Turned on' : 'Turned off'} account "${target?.username ?? id}"`,
        run
      );
    });

    res.redirect(`/users?done=${active ? 'enabled' : 'disabled'}`);
  } catch (err) {
    next(err);
  }
});

router.get('/users/:id/password', async (req, res, next) => {
  try {
    const [target] = await db.query('SELECT id, full_name AS fullName FROM users WHERE id = @id', {
      id: Number(req.params.id),
    });
    if (!target) throw notFound('No such user.');

    res.render('users/password', {
      title: `Reset password for ${target.fullName}`,
      target,
      error: null,
      minPassword: MIN_PASSWORD,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/users/:id/password', async (req, res, next) => {
  const id = Number(req.params.id);
  try {
    const password = req.body.password ?? '';
    if (password.length < MIN_PASSWORD) throw badRequest(`Password must be at least ${MIN_PASSWORD} characters.`);
    if (password !== req.body.confirm) throw badRequest('The passwords do not match.');

    // Hashed before the transaction, which holds up other requests while open.
    const hash = await auth.hashPassword(password);

    await db.transaction(async (run) => {
      await run(
        `UPDATE users SET password_hash = @hash, failed_login_attempts = 0, locked_until = NULL
         WHERE id = @id`,
        { id, hash }
      );
      // Sign them out everywhere, so an old session cannot outlive the old
      // password.
      await run('DELETE FROM sessions WHERE user_id = @id', { id });

      const [target] = await run('SELECT username FROM users WHERE id = @id', { id });
      await activity.log(req, 'user.password_reset', `Reset the password for "${target?.username ?? id}"`, run);
    });

    res.redirect('/users?done=password');
  } catch (err) {
    if (err.status === 400) {
      const [target] = await db.query('SELECT id, full_name AS fullName FROM users WHERE id = @id', { id });
      return res.status(400).render('users/password', {
        title: 'Reset password',
        target: target ?? { id, fullName: '' },
        error: err.message,
        minPassword: MIN_PASSWORD,
      });
    }
    next(err);
  }
});

/** Clears a lockout early, when someone has forgotten their own password. */
router.post('/users/:id/unlock', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [user] = await db.query('SELECT id, username FROM users WHERE id = @id', { id });
    if (!user) throw notFound('No such user.');

    await db.query(
      'UPDATE users SET locked_until = NULL, failed_login_attempts = 0 WHERE id = @id',
      { id }
    );
    await activity.log(req, 'user.unlocked', `Unlocked account "${user.username}"`);
    res.redirect('/users?done=unlocked');
  } catch (err) {
    next(err);
  }
});

module.exports = router;
