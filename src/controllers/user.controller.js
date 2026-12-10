const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { ok } = require('../utils/apiResponse');
const { toPublicUrl } = require('../utils/publicUrl');
const { toReportResponse } = require('../utils/reportMapper');
const { toOwnUser } = require('../utils/userMapper');
const { escapeLike } = require('../utils/searchTerm');

/**
 * GET /api/users/search?q=
 * Mencari pengguna berdasarkan username, nama, atau jurusan (maks. 20 hasil).
 * Jika query kosong, mengembalikan list kosong (awal pencarian kosong).
 */
async function searchUsers(req, res, next) {
  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cleanQuery = rawQuery.startsWith('@') ? rawQuery.substring(1).trim() : rawQuery;

    // Jika belum mengetik atau query kosong, kembalikan array kosong
    if (!cleanQuery) {
      return ok(res, []);
    }

    // FR-B4: "_" dan "%" dicari sebagai karakter biasa, bukan wildcard LIKE.
    const term = escapeLike(cleanQuery);
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { username: { contains: term } },
          { nama: { contains: term } },
          { jurusan: { contains: term } },
        ],
      },
      select: {
        id: true,
        username: true,
        nama: true,
        bio: true,
        fotoProfil: true,
        fakultas: true,
        jurusan: true,
      },
      take: 20,
      orderBy: {
        username: 'asc',
      },
    });

    const totals = users.length ? await prisma.report.groupBy({
      by: ['userId'],
      where: { userId: { in: users.map((u) => u.id) } },
      _count: { _all: true },
      _sum: { upvoteCount: true },
    }) : [];
    const totalsByUser = new Map(totals.map((row) => [row.userId, row]));
    const mapped = users.map((u) => {
      const totals = totalsByUser.get(u.id);
      const reportCount = totals?._count._all || 0;
      const totalUpvotes = totals?._sum.upvoteCount || 0;

      return {
        user_id: u.id,
        username: u.username.replace(/^@/, ''),
        nama: u.nama,
        bio: u.bio,
        foto_profil: toPublicUrl(u.fotoProfil),
        fakultas: u.fakultas,
        jurusan: u.jurusan,
        report_count: reportCount,
        total_upvotes: totalUpvotes,
      };
    });

    return ok(res, mapped);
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
    const rawUsername = (req.params.username || '').trim();
    const cleanUsername = (rawUsername.startsWith('@') ? rawUsername.substring(1).trim() : rawUsername).toLowerCase();

    if (!cleanUsername) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Username tidak valid' },
      });
    }

    const user = await prisma.user.findUnique({
      where: { username: cleanUsername },
      select: {
        id: true,
        username: true,
        nama: true,
        bio: true,
        fotoProfil: true,
        fakultas: true,
        jurusan: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Pengguna tidak ditemukan' },
      });
    }

    const totals = await prisma.report.aggregate({
      where: { userId: user.id },
      _count: { _all: true },
      _sum: { upvoteCount: true },
    });
    const reportCount = totals._count._all;
    const totalUpvotes = totals._sum.upvoteCount || 0;

    return ok(res, {
      user_id: user.id,
      username: user.username.replace(/^@/, ''),
      nama: user.nama,
      bio: user.bio,
      foto_profil: toPublicUrl(user.fotoProfil),
      fakultas: user.fakultas,
      jurusan: user.jurusan,
      report_count: reportCount,
      total_upvotes: totalUpvotes,
    });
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

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

function toWibParts(date) {
  const wib = new Date(new Date(date).getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth(); // 0..11
  const day = wib.getUTCDate(); // 1..31
  const weekday = (wib.getUTCDay() + 6) % 7; // 0 = Senin .. 6 = Minggu
  const dateKey = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, weekday, dateKey };
}

/**
 * GET /api/users/me/stats?period=minggu|bulan|semua
 * Mengembalikan statistik kontribusi pribadi pengguna yang sedang login (FR-17 & FR-B6),
 * sekaligus daftar laporan terbitan milik pengguna tersebut yang konsisten dengan Profil Publik.
 */
async function getMyStats(req, res, next) {
  try {
    const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim().toLowerCase() : 'semua';
    const period = ['minggu', 'bulan', 'semua'].includes(rawPeriod) ? rawPeriod : 'semua';

    const now = new Date();
    const nowParts = toWibParts(now);
    const todayStartUtcMs = Date.UTC(nowParts.year, nowParts.month, nowParts.day) - WIB_OFFSET_MS;
    const weekStartUtc = new Date(todayStartUtcMs - nowParts.weekday * 86400000);
    const weekEndUtc = new Date(weekStartUtc.getTime() + 7 * 86400000);
    const monthStartUtc = new Date(Date.UTC(nowParts.year, nowParts.month, 1) - WIB_OFFSET_MS);
    const monthEndUtc = new Date(Date.UTC(nowParts.year, nowParts.month + 1, 1) - WIB_OFFSET_MS);

    const allMyReports = await prisma.report.findMany({
      where: { userId: req.userId },
      include: {
        user: {
          select: { id: true, nama: true, username: true, fotoProfil: true },
        },
        media: {
          orderBy: { sortOrder: 'asc' },
        },
        upvotes: {
          select: { userId: true, createdAt: true },
        },
        bookmarks: {
          where: { userId: req.userId },
          select: { userId: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    // Total keseluruhan (100% identik dengan report_count & total_upvotes di Profil Publik)
    const allTimeReports = allMyReports.length;
    const allTimeUpvotes = allMyReports.reduce((sum, r) => sum + (r.upvoteCount || 0), 0);
    const reportsThisMonth = allMyReports.filter(
      (r) => r.createdAt >= monthStartUtc && r.createdAt < monthEndUtc
    ).length;

    // Filter laporan berdasarkan periode yang dipilih
    const filteredReports = allMyReports.filter((r) => {
      if (period === 'minggu') return r.createdAt >= weekStartUtc && r.createdAt < weekEndUtc;
      if (period === 'bulan') return r.createdAt >= monthStartUtc && r.createdAt < monthEndUtc;
      return true;
    });

    // Kumpulkan event upvote berdasarkan waktu upvote diterima (upvotes.created_at)
    // dengan fallback ke createdAt laporan apabila ada selisih dari data seed.
    const dailyUpvotes = new Map();
    const addDailyUpvote = (date, count = 1) => {
      if (count <= 0) return;
      const { dateKey } = toWibParts(date);
      dailyUpvotes.set(dateKey, (dailyUpvotes.get(dateKey) || 0) + count);
    };

    for (const r of allMyReports) {
      const upvoteRows = Array.isArray(r.upvotes) ? r.upvotes : [];
      for (const u of upvoteRows) {
        addDailyUpvote(u.createdAt, 1);
      }
      const remainder = (r.upvoteCount || 0) - upvoteRows.length;
      if (remainder > 0) {
        addDailyUpvote(r.createdAt, remainder);
      }
    }

    // Susun seri grafik tren sesuai periode
    let trendUnit = 'Bulan';
    let trendLabels = [];
    let trendValues = [];

    if (period === 'minggu') {
      trendUnit = 'Hari';
      trendLabels = [...DAY_LABELS];
      trendValues = Array(7).fill(0);
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStartUtc.getTime() + i * 86400000 + 3600000);
        const { dateKey } = toWibParts(d);
        trendValues[i] = dailyUpvotes.get(dateKey) || 0;
      }
    } else if (period === 'bulan') {
      trendUnit = 'Tanggal';
      const daysInMonth = new Date(Date.UTC(nowParts.year, nowParts.month + 1, 0)).getUTCDate();
      trendLabels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
      trendValues = Array(daysInMonth).fill(0);
      const ymPrefix = `${String(nowParts.year).padStart(4, '0')}-${String(nowParts.month + 1).padStart(2, '0')}-`;
      for (let day = 1; day <= daysInMonth; day++) {
        const key = `${ymPrefix}${String(day).padStart(2, '0')}`;
        trendValues[day - 1] = dailyUpvotes.get(key) || 0;
      }
    } else {
      trendUnit = 'Bulan';
      let minYear = nowParts.year;
      let minMonth = nowParts.month;
      for (const r of allMyReports) {
        const p = toWibParts(r.createdAt);
        if (p.year < minYear || (p.year === minYear && p.month < minMonth)) {
          minYear = p.year;
          minMonth = p.month;
        }
      }
      for (const dateKey of dailyUpvotes.keys()) {
        const [yStr, mStr] = dateKey.split('-');
        const y = Number(yStr);
        const m = Number(mStr) - 1;
        if (y < minYear || (y === minYear && m < minMonth)) {
          minYear = y;
          minMonth = m;
        }
      }
      let monthCount = (nowParts.year - minYear) * 12 + (nowParts.month - minMonth) + 1;
      if (monthCount > 12) monthCount = 12;
      if (monthCount < 2) monthCount = 2;

      const startDate = new Date(Date.UTC(nowParts.year, nowParts.month - (monthCount - 1), 1));
      const startYear = startDate.getUTCFullYear();
      const startMonth = startDate.getUTCMonth();

      trendLabels = [];
      trendValues = Array(monthCount).fill(0);
      for (let i = 0; i < monthCount; i++) {
        const d = new Date(Date.UTC(startYear, startMonth + i, 1));
        trendLabels.push(MONTH_LABELS[d.getUTCMonth()]);
      }
      for (const [dateKey, count] of dailyUpvotes.entries()) {
        const [yStr, mStr] = dateKey.split('-');
        const y = Number(yStr);
        const m = Number(mStr) - 1;
        const idx = (y - startYear) * 12 + (m - startMonth);
        if (idx >= 0 && idx < monthCount) {
          trendValues[idx] += count;
        }
      }
    }

    const reportsUpvotesSum = filteredReports.reduce((sum, r) => sum + (r.upvoteCount || 0), 0);
    const trendUpvotesSum = trendValues.reduce((sum, v) => sum + v, 0);
    const totalUpvotesReceived = period === 'semua'
      ? allTimeUpvotes
      : Math.max(reportsUpvotesSum, trendUpvotesSum);

    const conditionCount = filteredReports.filter((r) => r.category === 'kondisi_kampus').length;
    const infoCount = filteredReports.filter((r) => r.category === 'informasi_penting').length;

    let topReport = null;
    if (filteredReports.length > 0) {
      const sorted = filteredReports.slice().sort((a, b) => {
        const diff = (b.upvoteCount || 0) - (a.upvoteCount || 0);
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      topReport = toReportResponse(sorted[0], req.userId);
    }

    const mappedReports = allMyReports.map((r) => toReportResponse(r, req.userId));

    return ok(res, {
      period,
      all_time_reports: allTimeReports,
      all_time_upvotes: allTimeUpvotes,
      total_reports: filteredReports.length,
      reports_this_month: reportsThisMonth,
      total_upvotes_received: totalUpvotesReceived,
      by_category: {
        kondisi_kampus: conditionCount,
        informasi_penting: infoCount,
      },
      trend: {
        unit: trendUnit,
        labels: trendLabels,
        values: trendValues,
      },
      top_report: topReport,
      reports: mappedReports,
    });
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

