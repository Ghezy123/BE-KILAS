const { Router } = require('express');
const controller = require('../controllers/testing.controller');
const { requireAuth } = require('../middlewares/auth');
const validate = require('../middlewares/validate');
const schemas = require('../validators/testing.validator');

const router = Router();

router.get('/notifications', requireAuth, controller.getNotificationTestStatus);

router.post(
  '/notifications',
  requireAuth,
  validate({ body: schemas.sendTestNotification }),
  controller.sendTestNotification,
);

module.exports = router;
