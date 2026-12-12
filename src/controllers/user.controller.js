const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { ok } = require('../utils/apiResponse');
const { toOwnUser } = require('../utils/userMapper');
const userService = require('../services/user.service');
const statsService = require('../services/stats.service');

/**
 * GET /api/users/search?q=
 * Mencari pengguna berdasarkan username, nama, atau jurusan (maks. 20 hasil).
 * Jika query kosong, mengembalikan list kosong (awal pencarian kosong).
 */
async function searchUsers(req, res, next) {
  try {
    return ok(res, await userService.searchUsers(req.query.q));
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/users/:username
 * Mengembalikan profil publik pengguna berdasarkan username (untuk QR Profile & Profil Publik).
 */
async function getUserByUsername(req, res, next) {
  try {
    const username = userService.stripAt(req.params.username || '').toLowerCase();
    const profile = username ? await userService.getPublicProfile(username) : null;

    if (!profile) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: username ? 'Pengguna tidak ditemukan' : 'Username tidak valid',
        },
      });
    }

    return ok(res, profile);
  } catch (error) {
    next(error);
  }
}

const ACTIVITY_TYPE_ALIASES = {
  create_report: ['buat_laporan'],
  buat_laporan: ['buat_laporan'],
  buatlaporan: ['buat_laporan'],
  update_report: ['ubah_laporan'],
  ubah_laporan: ['ubah_laporan'],
  ubahlaporan: ['ubah_laporan'],
  delete_report: ['hapus_laporan'],
  hapus_laporan: ['hapus_laporan'],
  hapuslaporan: ['hapus_laporan'],
  upvote_report: ['upvote_laporan'],
  upvote_laporan: ['upvote_laporan'],
  upvote: ['upvote_laporan'],
  bookmark_report: ['bookmark_laporan'],
  bookmark_laporan: ['bookmark_laporan'],
  bookmark: ['bookmark_laporan'],
  laporan: ['buat_laporan', 'ubah_laporan', 'hapus_laporan'],
};

function parseActivityDateBound(raw, isEnd) {
  const value = String(raw).trim();
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const suffix = isEnd ? 'T23:59:59.999+07:00' : 'T00:00:00.000+07:00';
    const parsed = new Date(`${value}${suffix}`);
    if (Number.isNaN(parsed.getTime())) {
      throw AppError.validation(null, 'Format tanggal tidak valid (gunakan YYYY-MM-DD)');
    }
    return parsed;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw AppError.validation(null, 'Format tanggal tidak valid (gunakan YYYY-MM-DD)');
  }
  return parsed;
}

/**
 * GET /api/users/me/activities?type=...&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 * Mengambil riwayat aktivitas pribadi user saat ini (FR-C5).
 */
async function getMyActivities(req, res, next) {
  try {
    const where = { userId: req.userId };

    const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : '';
    if (rawType && rawType !== 'all' && rawType !== 'semua') {
      const mappedTypes = ACTIVITY_TYPE_ALIASES[rawType];
      if (!mappedTypes) {
        throw AppError.validation(null, 'Filter jenis aktivitas tidak valid');
      }
      where.actionType = mappedTypes.length === 1 ? mappedTypes[0] : { in: mappedTypes };
    }

    const startDate = req.query.startDate ? parseActivityDateBound(req.query.startDate, false) : null;
    const endDate = req.query.endDate ? parseActivityDateBound(req.query.endDate, true) : null;
    if (startDate && endDate && startDate > endDate) {
      throw AppError.validation(null, 'Tanggal awal harus sebelum atau sama dengan tanggal akhir');
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = startDate;
      if (endDate) where.createdAt.lte = endDate;
    }

    const activities = await prisma.activityLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const actionMap = {
      buat_laporan: {
        type: 'buatLaporan',
        code: 'CREATE_REPORT',
        title: 'Anda membuat laporan baru',
      },
      ubah_laporan: {
        type: 'ubahLaporan',
        code: 'UPDATE_REPORT',
        title: 'Anda mengedit laporan',
      },
      hapus_laporan: {
        type: 'hapusLaporan',
        code: 'DELETE_REPORT',
        title: 'Anda menghapus laporan',
      },
      upvote_laporan: {
        type: 'upvote',
        code: 'UPVOTE_REPORT',
        title: 'Anda menyukai (upvote) laporan',
      },
      bookmark_laporan: {
        type: 'bookmark',
        code: 'BOOKMARK_REPORT',
        title: 'Anda menyimpan laporan ke bookmark',
      },
    };

    const mapped = activities.map((a) => {
      const meta = actionMap[a.actionType] || {
        type: 'buatLaporan',
        code: 'CREATE_REPORT',
        title: 'Aktivitas Laporan',
      };
      return {
        id: a.id,
        action_type: meta.type,
        action_code: meta.code,
        title: meta.title,
        description: a.reportTitle || '',
        timestamp: a.createdAt.toISOString(),
        report_id: a.reportId,
      };
    });

    return ok(res, mapped);
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/users/me/activities/:id
 * Menghapus satu entri riwayat aktivitas milik user yang sedang login (FR-C5).
 */
async function deleteMyActivity(req, res, next) {
  try {
    const { id } = req.params;
    const activity = await prisma.activityLog.findUnique({ where: { id } });

    if (!activity || activity.userId !== req.userId) {
      throw AppError.notFound('Riwayat aktivitas tidak ditemukan');
    }

    await prisma.activityLog.delete({ where: { id } });
    return ok(res, { id, message: 'Riwayat aktivitas berhasil dihapus' });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/users/me/activities
 * Menghapus seluruh riwayat aktivitas milik user yang sedang login (FR-C5).
 */
async function clearMyActivities(req, res, next) {
  try {
    await prisma.activityLog.deleteMany({
      where: { userId: req.userId },
    });
    return ok(res, { message: 'Seluruh riwayat aktivitas berhasil dihapus' });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/users/me/preferences
 * Memperbarui preferensi pengingat harian user (FR-C1).
 */
async function updateMyPreferences(req, res, next) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawValue = body.pengingat_aktif ?? body.dailyReminderEnabled ?? body.pengingatAktif;
    if (typeof rawValue !== 'boolean') {
      throw AppError.validation(null, 'Nilai pengingat harian harus berupa boolean');
    }

    const updated = await prisma.user.update({
      where: { id: req.userId },
      data: { pengingatAktif: rawValue },
    });

    return ok(res, {
      ...toOwnUser(updated),
      dailyReminderEnabled: updated.pengingatAktif,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/users/me/devices
 * Mendaftarkan atau memperbarui token perangkat FCM milik user yang sedang login.
 */
async function registerDeviceToken(req, res, next) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawToken = body.fcm_token ?? body.fcmToken ?? '';
    const fcmToken = typeof rawToken === 'string' ? rawToken.trim() : '';
    const rawPlatform = typeof body.platform === 'string' ? body.platform.trim().toLowerCase() : 'android';
    const platform = rawPlatform === 'ios' ? 'ios' : 'android';

    if (!fcmToken || fcmToken.length > 255) {
      throw AppError.validation(null, 'Token perangkat FCM tidak valid');
    }

    const record = await prisma.deviceToken.upsert({
      where: { fcmToken },
      update: { userId: req.userId, platform },
      create: { userId: req.userId, fcmToken, platform },
    });

    return ok(res, {
      token_id: record.id,
      fcm_token: record.fcmToken,
      platform: record.platform,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/users/me/devices/:fcmToken
 * Menghapus token perangkat FCM milik user saat logout.
 */
async function unregisterDeviceToken(req, res, next) {
  try {
    const fcmToken = (req.params.fcmToken || '').trim();
    if (!fcmToken) {
      throw AppError.validation(null, 'Token perangkat FCM wajib diisi');
    }

    await prisma.deviceToken.deleteMany({
      where: {
        userId: req.userId,
        fcmToken,
      },
    });

    return ok(res, { message: 'Token perangkat berhasil dihapus' });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/users/me/stats?period=minggu|bulan|semua
 * Mengembalikan statistik kontribusi pribadi pengguna yang sedang login (FR-17 & FR-B6),
 * sekaligus daftar laporan terbitan milik pengguna tersebut yang konsisten dengan Profil Publik.
 */
async function getMyStats(req, res, next) {
  try {
    return ok(res, await statsService.getUserStats(req.userId, req.query.period));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  searchUsers,
  getUserByUsername,
  getMyActivities,
  deleteMyActivity,
  clearMyActivities,
  updateMyPreferences,
  registerDeviceToken,
  unregisterDeviceToken,
  getMyStats,
};

