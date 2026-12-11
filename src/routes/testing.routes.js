const { Router } = require('express');
const controller = require('../controllers/testing.controller');
const { requireAuth } = require('../middlewares/auth');
const validate = require('../middlewares/validate');
const schemas = require('../validators/testing.validator');

/**
 * Menu Testing (demo & pengembangan). Notifikasi uji hanya dikirim ke akun
 * yang sedang login, dan hanya aktif bila ENABLE_TEST_NOTIFICATIONS=true.
 */
const router = Router();

// GET /api/testing/notifications
router.get('/notifications', requireAuth, controller.getNotificationTestStatus);

// POST /api/testing/notifications
router.post(
  '/notifications',
  requireAuth,
  validate({ body: schemas.sendTestNotification }),
  controller.sendTestNotification,
);

module.exports = router;
