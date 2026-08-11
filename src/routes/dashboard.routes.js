const express = require('express');

const dashboardController = require('./../controllers/dashboard.controller');
const { requireAuth, requireRole } = require('./../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, (req, res) => res.redirect('/dashboard'));

router.get('/dashboard', requireAuth, requireRole('admin', 'assistant'), dashboardController.showDashboard);

module.exports = router;
