const { Router } = require('express');
const controller = require('../controllers/user.controller');
const { requireAuth } = require('../middlewares/auth');
const { uploadAvatar } = require('../middlewares/upload');

const router = Router();

// PATCH/PUT /api/users/me (Perbarui profil & foto profil pengguna yang sedang login)
router.patch('/me', requireAuth, uploadAvatar, controller.updateMyProfile);
router.put('/me', requireAuth, uploadAvatar, controller.updateMyProfile);

// GET /api/users/me/activities (Riwayat aktivitas user yang sedang login, dukung filter type & tanggal)
router.get('/me/activities', requireAuth, controller.getMyActivities);

// DELETE /api/users/me/activities/:id (Hapus satu entri riwayat aktivitas)
router.delete('/me/activities/:id', requireAuth, controller.deleteMyActivity);

// DELETE /api/users/me/activities (Hapus seluruh riwayat aktivitas milik user)
router.delete('/me/activities', requireAuth, controller.clearMyActivities);

// PATCH /api/users/me/preferences (Simpan preferensi pengingat harian FR-C1)
router.patch('/me/preferences', requireAuth, controller.updateMyPreferences);

// POST /api/users/me/devices & DELETE /api/users/me/devices/:fcmToken (Registrasi token FCM perangkat)
router.post('/me/devices', requireAuth, controller.registerDeviceToken);
router.delete('/me/devices/:fcmToken', requireAuth, controller.unregisterDeviceToken);

// GET /api/users/me/stats?period=minggu|bulan|semua (Statistik kontribusi pribadi FR-17 & FR-B6)
router.get('/me/stats', requireAuth, controller.getMyStats);

// GET /api/users/search?q=
router.get('/search', controller.searchUsers);

// GET /api/users/:username (Profil publik untuk QR Profile & link)
router.get('/:username', controller.getUserByUsername);

module.exports = router;


