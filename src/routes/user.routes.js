const { Router } = require('express');
const controller = require('../controllers/user.controller');
const { requireAuth } = require('../middlewares/auth');
const { uploadAvatar } = require('../middlewares/upload');

const router = Router();

router.patch('/me', requireAuth, uploadAvatar, controller.updateMyProfile);
router.put('/me', requireAuth, uploadAvatar, controller.updateMyProfile);

router.get('/me/activities', requireAuth, controller.getMyActivities);

router.delete('/me/activities/:id', requireAuth, controller.deleteMyActivity);

router.delete('/me/activities', requireAuth, controller.clearMyActivities);

router.patch('/me/preferences', requireAuth, controller.updateMyPreferences);

router.post('/me/devices', requireAuth, controller.registerDeviceToken);
router.delete('/me/devices/:fcmToken', requireAuth, controller.unregisterDeviceToken);

router.get('/me/stats', requireAuth, controller.getMyStats);

router.get('/search', controller.searchUsers);

router.get('/:username', controller.getUserByUsername);

module.exports = router;
